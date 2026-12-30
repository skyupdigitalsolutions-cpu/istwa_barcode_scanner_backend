// A field that was emptied is saved as null, so the old value does not stay.
export const emptyAsNull = (keys, input) =>
  ({ ...input, ...Object.fromEntries(keys.map((key) => [key, input[key] ?? null])) });
