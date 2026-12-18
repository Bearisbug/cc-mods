import type { McpsRules } from '../types'

// 没有目录设置时的默认值放在这个键下，缺省为开
export const DEFAULT = '*'

export type Effective = { isOn: boolean; from: string }

// 最近的上级目录（含本目录）的设置优先，都没有时看默认；skip 用来算「不算这个目录自己的设置时」继承到什么
export function effective(all: McpsRules, dir: string, server: string, skip?: string): Effective {
  const owners = Object.keys(all)
    .filter(d => d !== DEFAULT && d !== skip && (dir === d || dir.startsWith(d.endsWith('/') ? d : `${d}/`)))
    .sort((a, b) => b.length - a.length)
  for (const d of owners) {
    const value = all[d]?.[server]
    if (value !== undefined) return { isOn: value, from: d }
  }
  return { isOn: all[DEFAULT]?.[server] ?? true, from: DEFAULT }
}

// 写一条设置；和不写时的结果相同就删掉，记录里只留真正改过的
export function setRule(all: McpsRules, owner: string, server: string, isOn: boolean): McpsRules {
  const next: McpsRules = { ...all, [owner]: { ...all[owner], [server]: isOn } }
  const inherited = owner === DEFAULT ? true : effective(all, owner, server, owner).isOn
  if (inherited === isOn) delete next[owner]?.[server]
  if (Object.keys(next[owner] ?? {}).length === 0) delete next[owner]
  return next
}
