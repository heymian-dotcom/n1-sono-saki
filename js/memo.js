// 把花钱生成的东西（朗读、查到的用例）存在这台设备上，下次不用再生成
const BOX = 'n1-after-memo-1', url = k => new URL('memo/' + encodeURIComponent(k), location.href).href;
export async function recall(key) { try { return await (await caches.open(BOX)).match(url(key)); } catch { return undefined; } }
export async function keep(key, body, type) { try { await (await caches.open(BOX)).put(url(key), new Response(body, { headers: { 'content-type': type } })); } catch { /* 存不下就算了 */ } }
