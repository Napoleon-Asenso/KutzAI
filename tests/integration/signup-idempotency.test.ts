import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import type { ActionResult } from "../../src/lib/validation/errors";
import type { SignupAccountResult } from "../../src/server/services/signup-service";

try {
  process.loadEnvFile(".env");
} catch {
  // The file is optional; CI supplies environment variables directly.
}

const databaseConfigured = Boolean(process.env.DATABASE_URL);

type PrismaModule = typeof import("../../src/lib/db/prisma");
type SignupServiceModule = typeof import("../../src/server/services/signup-service");
type SignupStoreModule = typeof import("../../src/server/services/signup-request-store");
type ThrottleServiceModule = typeof import("../../src/server/services/auth-throttle-service");

describe(
  "signup idempotency and race integration",
  { skip: databaseConfigured ? false : "DATABASE_URL is not configured" },
  () => {
    let prisma: PrismaModule["prisma"];
    let createSignupAccount: SignupServiceModule["createSignupAccount"];
    let claimSignupRequest: SignupStoreModule["claimSignupRequest"];
    let markSignupRequestSucceeded: SignupStoreModule["markSignupRequestSucceeded"];
    let SignupClaimLostError: SignupStoreModule["SignupClaimLostError"];
    let hashThrottleValue: ThrottleServiceModule["hashThrottleValue"];

    const suffix = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const correlationId = `signup-it-${suffix}`;
    const userIds = new Set<string>();
    const workspaceIds = new Set<string>();
    const emails = new Set<string>();
    const ips = new Set<string>();
    const keys = new Set<string>();

    before(async () => {
      ({ prisma } = await import("../../src/lib/db/prisma"));
      ({ createSignupAccount } = await import(
        "../../src/server/services/signup-service"
      ));
      ({
        claimSignupRequest,
        markSignupRequestSucceeded,
        SignupClaimLostError,
      } = await import("../../src/server/services/signup-request-store"));
      ({ hashThrottleValue } = await import(
        "../../src/server/services/auth-throttle-service"
      ));

      const freePlan = await prisma.plan.findUnique({
        where: { tier: "FREE" },
        select: { tier: true },
      });
      assert.ok(freePlan, "the Free plan must be seeded before signup tests");
    });

    after(async () => {
      if (!prisma) {
        return;
      }

      const userIdList = [...userIds];
      const workspaceIdList = [...workspaceIds];
      const emailList = [...emails];
      const ipList = [...ips];
      const keyList = [...keys];

      if (workspaceIdList.length > 0) {
        await prisma.workspace.deleteMany({
          where: { id: { in: workspaceIdList } },
        });
      }
      if (userIdList.length > 0) {
        await prisma.user.deleteMany({ where: { id: { in: userIdList } } });
      }
      if (emailList.length > 0 || keyList.length > 0) {
        await prisma.signupRequest.deleteMany({
          where: {
            OR: [
              ...(emailList.length > 0 ? [{ email: { in: emailList } }] : []),
              ...(keyList.length > 0
                ? [{ idempotencyKey: { in: keyList } }]
                : []),
            ],
          },
        });
      }

      const throttleHashes = [...emailList, ...ipList].map(hashThrottleValue);
      if (throttleHashes.length > 0) {
        await prisma.authThrottle.deleteMany({
          where: { keyHash: { in: throttleHashes } },
        });
      }

      await prisma.$disconnect();
    });

    function testEmail(label: string): string {
      return `signup-${label}-${suffix}@example.test`;
    }

    function track(
      result: ActionResult<SignupAccountResult>,
      email: string,
      ip: string,
      key: string
    ): void {
      emails.add(email);
      ips.add(ip);
      keys.add(key);
      if (result.ok) {
        userIds.add(result.data.userId);
        workspaceIds.add(result.data.workspaceId);
      }
    }

    it("returns the original account for a replayed idempotency key", async () => {
      const email = testEmail("replay");
      const ip = "198.51.100.101";
      const key = randomUUID();
      const input = {
        name: "Replay User",
        email,
        password: "ValidPass123!",
      };

      const first = await createSignupAccount(
        input,
        key,
        ip,
        correlationId
      );
      track(first, email, ip, key);
      assert.equal(first.ok, true);
      if (!first.ok) {
        return;
      }
      assert.equal(first.data.created, true);

      const second = await createSignupAccount(
        input,
        key,
        ip,
        correlationId
      );
      track(second, email, ip, key);
      assert.equal(second.ok, true);
      if (!second.ok) {
        return;
      }

      assert.equal(second.data.created, false);
      assert.equal(second.data.userId, first.data.userId);
      assert.equal(second.data.workspaceId, first.data.workspaceId);
      assert.equal(
        await prisma.user.count({ where: { email } }),
        1,
        "a replay must not create a second account"
      );

      const record = await prisma.signupRequest.findUnique({
        where: { idempotencyKey: key },
        select: { status: true, userId: true },
      });
      assert.equal(record?.status, "SUCCEEDED");
      assert.equal(record?.userId, first.data.userId);
    });

    it("serializes concurrent requests that share one idempotency key", async () => {
      const email = testEmail("same-key");
      const ip = "198.51.100.102";
      const key = randomUUID();
      const input = {
        name: "Same Key User",
        email,
        password: "ValidPass123!",
      };

      const results = await Promise.all([
        createSignupAccount(input, key, ip, correlationId),
        createSignupAccount(input, key, ip, correlationId),
      ]);
      for (const result of results) {
        track(result, email, ip, key);
      }

      const successes = results.filter((result) => result.ok);
      const failures = results.filter((result) => !result.ok);
      assert.ok(successes.length >= 1, "one request must create the account");
      assert.equal(
        successes.filter((result) => result.data.created).length,
        1,
        "exactly one request may create the account"
      );
      for (const failure of failures) {
        assert.equal(failure.error.code, "AUTH_SIGNUP_IN_PROGRESS");
      }

      assert.equal(
        await prisma.user.count({ where: { email } }),
        1,
        "concurrent same-key requests must create one account"
      );

      const retry = await createSignupAccount(
        input,
        key,
        ip,
        correlationId
      );
      track(retry, email, ip, key);
      assert.equal(retry.ok, true);
      if (retry.ok) {
        assert.equal(retry.data.created, false);
      }
    });

    it("allows only one account when concurrent requests race on email", async () => {
      const email = testEmail("email-race");
      const ip = "198.51.100.103";
      const keyA = randomUUID();
      const keyB = randomUUID();
      const input = {
        name: "Email Race User",
        email,
        password: "ValidPass123!",
      };

      const results = await Promise.all([
        createSignupAccount(input, keyA, ip, correlationId),
        createSignupAccount(input, keyB, ip, correlationId),
      ]);
      for (const [index, result] of results.entries()) {
        track(result, email, ip, index === 0 ? keyA : keyB);
      }

      const successes = results.filter((result) => result.ok);
      const failures = results.filter((result) => !result.ok);
      assert.equal(successes.length, 1);
      assert.equal(failures.length, 1);
      assert.equal(
        failures[0]?.ok === false ? failures[0].error.code : null,
        "AUTH_SIGNUP_EMAIL_UNAVAILABLE"
      );

      assert.equal(
        await prisma.user.count({ where: { email } }),
        1,
        "the email unique constraint must win the race"
      );

      const records = await prisma.signupRequest.findMany({
        where: { idempotencyKey: { in: [keyA, keyB] } },
        select: { status: true },
      });
      assert.equal(
        records.filter((record) => record.status === "SUCCEEDED").length,
        1
      );
      assert.equal(
        records.filter((record) => record.status === "PENDING").length,
        0,
        "a failed contender must release its claim"
      );
    });

    it("rejects reusing an idempotency key for another email", async () => {
      const email = testEmail("key-owner");
      const otherEmail = testEmail("key-other");
      const ip = "198.51.100.104";
      const key = randomUUID();

      const first = await createSignupAccount(
        {
          name: "Key Owner",
          email,
          password: "ValidPass123!",
        },
        key,
        ip,
        correlationId
      );
      track(first, email, ip, key);
      assert.equal(first.ok, true);

      const second = await createSignupAccount(
        {
          name: "Other User",
          email: otherEmail,
          password: "ValidPass123!",
        },
        key,
        ip,
        correlationId
      );
      track(second, otherEmail, ip, key);
      assert.equal(second.ok, false);
      if (!second.ok) {
        assert.equal(second.error.code, "AUTH_SIGNUP_EMAIL_UNAVAILABLE");
      }
      assert.equal(
        await prisma.user.count({ where: { email: otherEmail } }),
        0
      );
    });

    it("prevents an abandoned claim from committing after a takeover", async () => {
      const key = randomUUID();
      const email = testEmail("stale-claim");
      keys.add(key);
      emails.add(email);

      await prisma.signupRequest.create({
        data: {
          idempotencyKey: key,
          email,
          claimToken: "abandoned-claim",
          createdAt: new Date(Date.now() - 10 * 60 * 1000),
        },
      });

      const takeover = await claimSignupRequest(key, email, new Date());
      assert.equal(takeover.kind, "claimed");
      if (takeover.kind !== "claimed") {
        return;
      }

      await assert.rejects(
        prisma.$transaction(async (tx) => {
          await markSignupRequestSucceeded(
            tx,
            key,
            "abandoned-claim",
            "stale-user",
            "stale-workspace"
          );
        }),
        (err) => err instanceof SignupClaimLostError
      );

      const record = await prisma.signupRequest.findUnique({
        where: { idempotencyKey: key },
        select: { status: true, claimToken: true },
      });
      assert.equal(record?.status, "PENDING");
      assert.equal(record?.claimToken, takeover.claimToken);
    });

    it("requires the original password before resuming a completed signup", async () => {
      const email = testEmail("password-replay");
      const ip = "198.51.100.105";
      const key = randomUUID();

      const first = await createSignupAccount(
        {
          name: "Password Replay",
          email,
          password: "ValidPass123!",
        },
        key,
        ip,
        correlationId
      );
      track(first, email, ip, key);
      assert.equal(first.ok, true);

      const second = await createSignupAccount(
        {
          name: "Password Replay",
          email,
          password: "WrongPass123!",
        },
        key,
        ip,
        correlationId
      );
      track(second, email, ip, key);
      assert.equal(second.ok, false);
      if (!second.ok) {
        assert.equal(second.error.code, "AUTH_SIGNUP_EMAIL_UNAVAILABLE");
      }
      assert.equal(await prisma.user.count({ where: { email } }), 1);
    });
  }
);
