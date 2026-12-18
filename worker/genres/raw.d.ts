/** Vite gives the content of a file as a string when the import path ends with "?raw". */
declare module "*?raw" {
  const content: string;
  export default content;
}
