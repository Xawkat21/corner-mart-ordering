const fs = require('node:fs')
const assert = require('node:assert/strict')
const vm = require('node:vm')
process.chdir(__dirname)

const read = f => fs.readFileSync(f, 'utf8').replace(/\r/g, '')
const [cats, items] = require('./miniapp/catalog.js')
const source = read('./miniapp/order.js')
const script = read('点单预览.html').split('<script>const [cats,items]=')[1].split('</script>')[0]
const preview = JSON.parse(script.split('\n')[0])

assert.equal(script.slice(script.indexOf('\n')).trim(), source.slice(source.indexOf('\n')).trim(), 'Web 点单预览与小程序 order.js 核心逻辑必须一致')
assert.deepEqual(preview[0], cats)
assert.equal(items.length, preview[1].length)

function simulate(data) {
  let page
  vm.runInNewContext(source, { require: () => data, Page(obj) { page = obj } })
  page.setData = (d, done) => { Object.assign(page.data, d); if (done) done() }
  page.onLoad()
  return page
}

const wx = simulate([cats, items]), web = simulate(preview)
const all = Array.from(web.matches)

const categoryRules = [
  [1, /薯条|薯片|辣条|方便面|饼干|火腿肠|口香糖|面包|^德芙$|^口水娃$/],
  [2, /奶茶粉|^雪碧|^百事可乐|^可口可乐|^矿泉水/],
  [3, /奶酪棒|^奶酪$|^芝士片$|酸酸乳$|炼奶$|^旺仔牛奶$/],
  [7, /甜筒|^巧桶$|雪糕$/],
  [9, /^香辣蒜$|火锅底料|^酱油$/],
  [10, /袜子|婴儿别针/],
  [11, /牙膏|洗发|洗衣|沐浴|洁厕|消毒液|香皂|洗手液|洗洁精|肥皂|护发素|润发|柔顺剂|内衣皂/]
]

for (const row of all) {
  assert(/[\u4e00-\u9fff]/.test(row.name), `商品名必须包含规范中文: ${row.name}`)
  for (const [cat, pattern] of categoryRules) {
    if (pattern.test(row.name)) assert.equal(row.cat, cat, `${row.name} 应归入 ${cats[cat]}`)
  }
  if (/薯片|薯条/.test(row.name)) assert.equal(row.group, 5, row.name)
  if (/辣条/.test(row.name)) assert.equal(row.group, 6, row.name)
}

const byCode = new Map()
for (const row of all) {
  for (const code of row.barcodes.split(' ')) {
    assert(!byCode.has(code), `重复条码: ${code}`)
    byCode.set(code, row)
  }
}
assert.equal(byCode.size, items.length)
assert.equal(all.length, wx.matches.length)

for (const p of [wx, web]) {
  p.reset()
  for (let i = 1; i < cats.length; i++) {
    p.choose({ currentTarget: { dataset: { id: i } } })
    assert.equal(p.data.cat, i)
  }
}

console.log(`目录校验通过：共 ${items.length} 个唯一条码，聚合为 ${all.length} 张标准商品卡，覆盖 ${cats.length - 1} 个分类。`)
