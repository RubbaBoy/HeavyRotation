// The Worker bundles each .bin file as binary data (see scripts/share-fonts.py).
declare module "*.bin" {
  const data: ArrayBuffer;
  export default data;
}
