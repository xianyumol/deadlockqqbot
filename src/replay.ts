export interface ReplayRecord {
  match_id: number | string
  demo_url?: string | null
}

// Probe only Valve's replay host. Never send the Deadlock API client's headers here.
export async function replayMessage(id: string, record: ReplayRecord, probe = fetch) {
  const url = record?.demo_url
  if (String(record?.match_id) !== id) return '回放数据与比赛 ID 不符，请稍后重试。'
  if (!url) return '比赛 #' + id + ' 暂无回放地址，可能尚未收录或已过期。'
  const match = typeof url === 'string' && /^https?:\/\/replay\d+\.valve\.net\/1422450\/(\d+)_\d+\.dem\.bz2$/.exec(url)
  if (!match || match[1] !== id) return '回放地址格式异常，请稍后重试。'
  let status: number | undefined
  try {
    const response = await probe(url, { method: 'HEAD', redirect: 'manual', signal: AbortSignal.timeout(4000) })
    status = response.status
  } catch {
    // A timeout from the bot's network does not establish that the file expired.
  }
  if (status === 404 || status === 410) return '比赛 #' + id + ' 的回放文件已失效或尚未上传。'
  const note = status === 200 ? '下载后解压为 .dem 文件' : '暂时无法验证文件，请尝试手动下载'
  return '【比赛回放】#' + id + '\n' + note + '\n' + url
}
