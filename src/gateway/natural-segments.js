/**
 * 自然分段文本工具：只定位已有的句末标点边界并原样切片。
 *
 * 这里不做任何正文改写（不加字、删字、替换标点或拼句），切片按原字符串
 * 顺序拼接后与输入完全相等；策略只决定“是否分段 / 最多几段”。与旧
 * delivery 分段保持同一安全边界：代码、链接、列表、操作结果、超长或
 * 过短文本一律保持整段。
 */

export const UNSAFE_SEGMENT_PATTERN =
  /```|`[^`\n]+`|https?:\/\/|www\.|(?:^|\n)\s*(?:#{1,6}\s|[-*+]\s|\d+[.)]\s|\|.*\|)|\b(?:JSON|XML|YAML|HTML)\b/iu;
export const ACTION_RESULT_PATTERN =
  /已(?:加入本次回复|发送|发布|点赞|收藏)|发送失败|发布结果不确定|结果不确定|操作已执行|QQ\s*空间|表情包已|图片已/iu;

export function visibleCharacterCount(text) {
  return Array.from(String(text ?? "").replace(/\s+/gu, "")).length;
}

export function naturalSentenceParts(text) {
  const value = String(text ?? "").trim();
  if (!value) return [];
  return (
    value.match(
      /[^。！？!?…]+[。！？!?…]+(?:[”’」』）)]*)|[^。！？!?…]+$/gu,
    ) ?? []
  )
    .map((part) => part.trim())
    .filter(Boolean);
}

/**
 * 找回归属原串的精确句段：前导/句间/尾随空白跟随相邻句段，拼接恒等。
 * 找不到对应原句时返回 null，调用方保持整段而不是猜测位置。
 */
function exactSentenceSlices(text, parts) {
  const value = String(text ?? "");
  const slices = [];
  let cursor = 0;
  for (const part of parts) {
    const at = value.indexOf(part, cursor);
    if (at < 0) return null;
    slices.push(value.slice(cursor, at + part.length));
    cursor = at + part.length;
  }
  if (slices.length === 0) return null;
  slices[slices.length - 1] += value.slice(cursor);
  return slices.join("") === value ? slices : null;
}

function balancedGroups(slices, groupCount) {
  const k = Math.max(1, Math.min(groupCount, slices.length));
  if (k <= 1) return [slices.join("")];
  const counts = slices.map((slice) => visibleCharacterCount(slice));
  const total = counts.reduce((sum, count) => sum + count, 0);
  const groups = [];
  let start = 0;
  let consumed = 0;
  for (let group = 1; group < k; group += 1) {
    const target = (total * group) / k;
    const maxCut = slices.length - (k - group);
    let bestCut = start + 1;
    let bestDiff = Number.POSITIVE_INFINITY;
    let acc = 0;
    for (let index = start; index < maxCut; index += 1) {
      acc += counts[index];
      const diff = Math.abs(consumed + acc - target);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestCut = index + 1;
      }
    }
    let groupCharacters = 0;
    for (let index = start; index < bestCut; index += 1) {
      groupCharacters += counts[index];
    }
    consumed += groupCharacters;
    groups.push(slices.slice(start, bestCut).join(""));
    start = bestCut;
  }
  groups.push(slices.slice(start).join(""));
  return groups;
}

/**
 * 按策略把文本切成最多 maxSegments 个自然段；无法安全切分时返回 [原文本]。
 * 条件与旧 canSegmentReply 对齐：12..180 可见字符、至少两个句子、每句
 * 2..120 字符、无代码/链接/操作结果，且每个分组结果仍在安全范围内。
 */
export function splitNaturalSentenceText(text, { maxSegments = 2 } = {}) {
  const value = String(text ?? "");
  const limit = Number.isInteger(maxSegments)
    ? Math.max(1, Math.min(8, maxSegments))
    : 2;
  if (limit < 2) return [value];
  const trimmed = value.trim();
  const total = visibleCharacterCount(trimmed);
  if (total < 12 || total > 180) return [value];
  if (UNSAFE_SEGMENT_PATTERN.test(trimmed) || ACTION_RESULT_PATTERN.test(trimmed)) {
    return [value];
  }
  const parts = naturalSentenceParts(value);
  if (parts.length < 2) return [value];
  if (
    !parts.every((part) => {
      const characters = visibleCharacterCount(part);
      return characters >= 2 && characters <= 120;
    })
  ) {
    return [value];
  }
  const slices = exactSentenceSlices(value, parts);
  if (!slices) return [value];
  const groups = balancedGroups(slices, Math.min(limit, parts.length));
  if (groups.length < 2) return [value];
  if (
    !groups.every((group) => {
      const characters = visibleCharacterCount(group);
      return characters >= 2 && characters <= 120;
    })
  ) {
    return [value];
  }
  return groups.join("") === value ? groups : [value];
}
