/** 界面文案标签：视图、墨形、画质与摄像头状态的显示名 */
export const VIEW_LABEL = ['正视图', '侧视图', '俯视图']

export const FORM_LABEL: Record<string, string> = { tree: '树形', ginger: '姜饼人', snow: '雪花雨' }

export const QUALITY_LABEL: Record<string, string> = { high: '高', mid: '中', low: '低' }

export const CAMERA_LABEL: Record<string, string> = {
  idle: '未开启',
  requesting: '启动中',
  live: '识别中',
  off: '已关闭',
  error: '不可用',
}
