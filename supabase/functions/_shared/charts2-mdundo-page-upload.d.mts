export const MDUndo_ENDPOINT: string;
export const MDUndo_MODE: "mdundo_page_upload";
export const MDUndo_PARSER: string;
export const MDUndo_ACK: string;
export function validateMdundoUpload(raw:string,capturedAt:string,now?:number):unknown;
export function buildMdundoPageForm(file:File,capturedAt:string,ack:boolean,now?:number):Promise<FormData>;
