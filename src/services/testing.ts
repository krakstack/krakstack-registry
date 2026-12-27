// Portable fixture options shared by local SQL drivers and the bundled Worker.
export const sqlNames = {
  transformQueryNames: (name: string) =>
    name.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`),
  transformResultNames: (name: string) =>
    name.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase()),
};
