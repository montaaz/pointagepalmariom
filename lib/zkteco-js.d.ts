// zkteco-js n'a pas de types : ce que la page Pointeuses utilise.
declare module "zkteco-js" {
  const Zkteco: any
  export default Zkteco
}
declare module "zkteco-js/src/helper/utils.js" {
  export function createUDPHeader(command: number, sessionId: number, replyId: number, data: string | Buffer): Buffer
}
