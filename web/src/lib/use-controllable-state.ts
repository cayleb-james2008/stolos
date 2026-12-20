import { useCallback, useEffect, useRef, useState } from "react";
import type { Dispatch, SetStateAction } from "react";

/**
 * Small controlled/uncontrolled state helper with the same contract as the Base UI
 * useControlled-style state we use elsewhere: `prop` wins when defined, `defaultProp`
 * seeds the local value, and `onChange` runs only when the value changes.
 */
export function useControllableState<T>({
  prop,
  defaultProp,
  onChange,
}: {
  prop?: T;
  defaultProp: T;
  onChange?: (value: T) => void;
}): [T, Dispatch<SetStateAction<T>>] {
  const [uncontrolled, setUncontrolled] = useState<T>(defaultProp);
  const isControlled = prop !== undefined;
  const value = isControlled ? prop : uncontrolled;
  const onChangeRef = useRef(onChange);
  const prevUncontrolledRef = useRef(uncontrolled);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    if (prevUncontrolledRef.current !== uncontrolled) {
      prevUncontrolledRef.current = uncontrolled;
      onChangeRef.current?.(uncontrolled);
    }
  }, [uncontrolled]);

  const setValue = useCallback<Dispatch<SetStateAction<T>>>(
    (next) => {
      const resolve = (prev: T) => (typeof next === "function" ? (next as (p: T) => T)(prev) : next);
      if (isControlled) {
        const nextValue = resolve(prop as T);
        if (nextValue !== prop) onChangeRef.current?.(nextValue);
      } else {
        setUncontrolled((prev) => resolve(prev));
      }
    },
    [isControlled, prop],
  );

  return [value, setValue];
}
