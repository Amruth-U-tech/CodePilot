/** A screenshot ready to send: a JPEG data URL for the model and a small preview kept in chat history. */
export interface Picture {data:string;thumb:string}
// The contract allows 1.4 MB; stay well below so history and text fit in the same message.
export const MAX_IMAGE_CHARS=1_000_000
const TYPES=/^image\/(png|jpeg|webp|gif|bmp)$/

function encode(bitmap:ImageBitmap,longest:number,quality:number){
  const scale=Math.min(1,longest/Math.max(bitmap.width,bitmap.height))
  const canvas=document.createElement('canvas')
  canvas.width=Math.max(1,Math.round(bitmap.width*scale))
  canvas.height=Math.max(1,Math.round(bitmap.height*scale))
  const ctx=canvas.getContext('2d')!
  ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height)
  ctx.drawImage(bitmap,0,0,canvas.width,canvas.height)
  return canvas.toDataURL('image/jpeg',quality)
}

/** Re-encode a pasted, dropped or chosen image as JPEG, shrinking it until it fits the limit. */
export async function prepare(file:Blob):Promise<Picture>{
  if(!TYPES.test(file.type))throw Error('Choose a PNG, JPEG or WebP image.')
  if(file.size>20*1024*1024)throw Error('That image is larger than 20 MB.')
  let bitmap:ImageBitmap
  try{bitmap=await createImageBitmap(file)}catch{throw Error('That image could not be read.')}
  try{
    let longest=2000,quality=0.88
    let data=encode(bitmap,longest,quality)
    while(data.length>MAX_IMAGE_CHARS&&longest>640){
      longest=Math.round(longest*0.8);quality=Math.max(0.6,quality-0.07)
      data=encode(bitmap,longest,quality)
    }
    if(data.length>MAX_IMAGE_CHARS)throw Error('That image is too detailed to send. Crop it to the problem and try again.')
    return {data,thumb:encode(bitmap,420,0.7)}
  }finally{bitmap.close()}
}

export const imageFrom=(items:DataTransferItemList|undefined|null)=>
  Array.from(items??[]).find(item=>item.kind==='file'&&TYPES.test(item.type))?.getAsFile()??null
