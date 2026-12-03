"use client";

import { useEffect } from "react";

type InputModality = "pointer" | "keyboard";

/*
 * Text inputs always match :focus-visible, even when clicked. Tracking how
 * focus was reached lets the input suppress its ring for pointer focus while
 * keeping it for Tab and assistive-technology navigation.
 */
let activeConsumers = 0;
let removeListeners: (() => void) | null = null;

function setModality(modality: InputModality): void {
  document.documentElement.dataset.inputModality = modality;
}

function attachListeners(): () => void {
  setModality("keyboard");

  const handlePointerDown = () => setModality("pointer");

  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Tab") {
      setModality("keyboard");
    }
  };

  document.addEventListener("pointerdown", handlePointerDown, true);
  document.addEventListener("keydown", handleKeyDown, true);

  return () => {
    document.removeEventListener("pointerdown", handlePointerDown, true);
    document.removeEventListener("keydown", handleKeyDown, true);
    delete document.documentElement.dataset.inputModality;
  };
}

export function useInputModality(): void {
  useEffect(() => {
    if (activeConsumers === 0) {
      removeListeners = attachListeners();
    }
    activeConsumers += 1;

    return () => {
      activeConsumers -= 1;
      if (activeConsumers === 0 && removeListeners) {
        removeListeners();
        removeListeners = null;
      }
    };
  }, []);
}
