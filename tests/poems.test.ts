import test from 'node:test'
import assert from 'node:assert/strict'
import { poems } from '../src/poems.ts'

test('每首诗词均有独立的题名、朝代、作者和完整标点',()=>{
  assert.ok(poems.length>=36)
  assert.equal(new Set(poems.map(p=>p.author+p.title)).size,poems.length)
  for(const {title,dynasty,author,text} of poems){
    for(const field of [title,dynasty,author,text])assert.ok(field.trim())
    assert.doesNotMatch(text,/[…\.]/)
    for(const line of text.split('\n').filter(Boolean)){
      assert.match(line,/[。？！]$/,title)
      assert.ok(line.length<=16,'请复核短屏上长句的显示：'+title)
    }
  }
})

test('旧书页的四句名句均能读到全文，长词保留上下阕',()=>{
  const works=[
    ['常建','题破山寺后禅院','山光悦鸟性，潭影空人心。',40],
    ['苏轼','临江仙·夜归临皋','小舟从此逝，江海寄余生。',60],
    ['陶渊明','饮酒·其五','采菊东篱下，悠然见南山。',50],
    ['王维','酬张少府','松风吹解带，山月照弹琴。',40],
  ] as const
  for(const [author,title,verse,length] of works){
    const poem=poems.find(p=>p.title===title)
    assert.ok(poem)
    assert.equal(poem.author,author)
    assert.ok(poem.text.includes(verse))
    assert.equal(poem.text.replace(/\P{Script=Han}/gu,'').length,length)
  }
  for(const name of ['临江仙','清平乐','西江月']){
    const poem=poems.find(p=>p.title.startsWith(name))
    assert.equal(poem?.text.split('\n\n').length,2)
  }
})
