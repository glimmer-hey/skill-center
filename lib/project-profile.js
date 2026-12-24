/**
 * What a project's sessions were about, expressed in the plugin's own taxonomy.
 *
 * The skill catalog already groups skills into functional categories, and each
 * category carries a hand-curated keyword list. So instead of inventing a
 * similarity metric per skill, ask one question per project: which categories of
 * work does this project's task text look like? Skills then follow from the
 * category they already belong to.
 *
 * Weighting matters: 「文档」「ui」 appear in nearly every project's text and would
 * make every project look like design work. A keyword is therefore weighted by
 * how rare it is across the projects being compared, and a category's score is
 * the share of its *distinctive* vocabulary that the project actually uses.
 */

/** One category's score for one project, 0..1, plus the keywords that carried it. */
export function profileOf(text, categories, { idf }) {
  const body = String(text || '').toLowerCase()
  if (body === '') return []
  const rows = []
  for (const category of categories) {
    const keywords = (category.keywords || []).map((k) => String(k).toLowerCase()).filter((k) => k.length >= 2)
    if (keywords.length === 0) continue
    let total = 0
    let covered = 0
    const hits = []
    for (const keyword of keywords) {
      const weight = idf(category.id, keyword)
      if (weight === 0) continue            // 到处都有的词不计分
      total += weight
      const count = body.split(keyword).length - 1
      if (count > 0) {
        // 出现即计满：再多的重复也只说明同一个话题，不该放大权重
        covered += weight
        if (hits.length < 4) hits.push(keyword)
      }
    }
    // 一个词都没命中就不输出：让调用方拿到的列表只有真正成立的分类
    if (total === 0 || covered === 0) continue
    rows.push({ categoryId: category.id, name: category.name, coverage: covered / total, weight: covered, hits })
  }
  // 分数取「集中度」而不是「覆盖率」：语料越大的项目什么都沾一点，用覆盖率
  // 会让最忙的那个项目把所有分类都认领走。集中度问的是「这个项目主要在做哪一类」。
  const sum = rows.reduce((n, r) => n + r.weight, 0)
  for (const row of rows) row.score = sum > 0 ? row.weight / sum : 0
  // 按「证据量」排序：分给谁看的是命中了多少实词，不是它在项目内的占比
  rows.sort((a, b) => b.weight - a.weight)
  return rows
}

/**
 * Cross-project keyword weights: a keyword present in every project says nothing
 * about which project a skill belongs to, so it contributes zero.
 */
export function buildKeywordIdf(projects, categories) {
  const keys = new Map()
  for (const category of categories) {
    for (const raw of category.keywords || []) {
      const keyword = String(raw).toLowerCase()
      if (keyword.length >= 2) keys.set(category.id + '|' + keyword, { category, keyword })
    }
  }
  const n = projects.length || 1
  const df = new Map()
  for (const [key, { keyword }] of keys) {
    let d = 0
    for (const project of projects) if (String(project || '').toLowerCase().includes(keyword)) d += 1
    df.set(key, d)
  }
  const idf = (categoryId, keyword) => {
    const d = df.get(categoryId + '|' + keyword) || 0
    if (d === 0 || d >= n) return 0
    return Math.log(1 + n / d)
  }
  return { idf, size: n }
}
