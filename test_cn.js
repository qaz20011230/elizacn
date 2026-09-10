/*
  test_cn.js - 中文版 ELIZA 引擎验证脚本（Node.js）
  运行: node test_cn.js
*/
'use strict';

const data = require('./elizacndata.js');
const ElizaCN = require('./elizacn.js');

for (const k in data) globalThis[k] = data[k];

let pass = 0, fail = 0;

function check(label, actual, expected) {
  const ok = actual === expected;
  if (ok) pass++; else fail++;
  console.log((ok ? '[PASS] ' : '[FAIL] ') + label);
  if (!ok) {
    console.log('        期望: ' + expected);
    console.log('        实际: ' + actual);
  }
}

console.log('========== 一、Weizenbaum 1966 示范对话（noRandom 复现模式） ==========');
{
  const eliza = new ElizaCN(true);
  const expected = [
    '在哪方面？',
    '你能想到一个具体的例子吗？',
    '你的男朋友让你来这里的？',
    '我很遗憾听到你大部分时间都很沮丧。',
    '你觉得来到这里能帮助你不再难过吗？',
    '如果你得到了些帮助，这对你意味着什么？',
    '多跟我说说你的家庭。',
    '你的家庭里还有谁照顾你？',
    '你的爸爸？',
    '你看到了什么相似之处？',
    '什么让你觉得我不是很强势？',
    '你为什么觉得我不和你争辩？',
    '你为什么认为我害怕你？',
    '当你想到你的爸爸时，你还想到什么？',
    '这和你男朋友让你来这里的有什么关系吗？'
  ];
  data.cnExampleDialogue.forEach(function (line, i) {
    const r = eliza.transform(line);
    check('示范对话 第' + (i + 1) + '句  ["' + line + '"]', r, expected[i]);
  });
}

console.log('\n========== 二、自由对话关键词测试（随机模式） ==========');
{
  const eliza = new ElizaCN(false);
  const tests = [
    '你好',
    '我很焦虑',
    '我总是加班',
    '我梦见我的妈妈了',
    '你害怕我吗',
    '我喜欢你',
    '我不想去上班',
    '我觉得自己很失败',
    '请问你叫什么名字',
    '你是电脑程序吗',
    '我爸爸和我妈妈吵架了',
    '没有人理解我',
    '也许吧',
    '对不起，我不该说这些',
    '我想睡觉',
    '谢谢你的帮助',
    'What is your name?'
  ];
  tests.forEach(function (t) {
    const r = eliza.transform(t);
    console.log('你:   ' + t);
    console.log('ELIZA: ' + r);
    console.log('---');
  });
}

console.log('\n========== 三、退出词与开场/告别 ==========');
{
  const eliza = new ElizaCN();
  const init = eliza.getInitial();
  console.log('开场白: ' + init);
  check('开场白非空', init.length > 0, true);
  const r = eliza.transform('再见');
  check('quit 标志', eliza.quit, true);
  check('返回告别语', r.length > 0, true);
}

console.log('\n========== 四、记忆重提（$ 规则） ==========');
{
  const eliza = new ElizaCN(true);
  const first = eliza.transform('是我的男朋友让我来这里的');
  console.log('首次回复: ' + first);
  const r = eliza.transform('恶霸们');  // 无匹配，应重提记忆
  console.log('重提回复: ' + r);
  check('记忆重提包含"男朋友"', r.indexOf('男朋友') >= 0, true);
}

console.log('\n========== 五、pres/posts 归一化 ==========');
{
  const eliza = new ElizaCN(true);
  const r = eliza.transform('俺想睡觉');
  console.log('"俺想睡觉" -> ' + r);
  check('pres 归一化生效（俺->我，回复不含"俺"）', r.indexOf('俺') < 0, true);
  const r2 = eliza.transform('我梦见我的妈妈了');
  console.log('"我梦见我的妈妈了" -> ' + r2);
  check('pres 不产生重复词（无"妈妈妈妈"）', r2.indexOf('妈妈妈妈') < 0, true);
}

console.log('\n========== 六、参数编号与边界回归 ==========');
{
  const eliza = new ElizaCN(true);
  // @开心：(2) = 情绪词本身
  const r1 = eliza.transform('我很开心');
  console.log('"我很开心" -> ' + r1);
  check('@开心 参数正确（含"开心"）', r1.indexOf('开心') >= 0, true);
  // * 我 @觉得 * 我 *：(4) = 第二个"我"之后（noRandom 连调两次轮换到参数版）
  eliza.transform('我觉得我能行');  // 第一次：无参版
  const r2 = eliza.transform('我觉得我能行');  // 第二次轮换：参数版
  console.log('"我觉得我能行" (第2次) -> ' + r2);
  check('@觉得-我 参数正确（含"能行"）', r2.indexOf('能行') >= 0, true);
  // @恋爱：(2) = 恋爱对象（noRandom 连调两次轮换到参数版）
  eliza.transform('我和男朋友吵架了');  // 第一次：无参版
  const r3 = eliza.transform('我和男朋友吵架了');  // 第二次轮换：参数版
  console.log('"我和男朋友吵架了" (第2次) -> ' + r3);
  check('@恋爱 参数正确（含"男朋友"）', r3.indexOf('男朋友') >= 0, true);
  // @肯定 不再含"对"："我觉得不对"不应触发肯定回复
  const r4 = eliza.transform('我觉得不对');
  console.log('"我觉得不对" -> ' + r4);
  check('"不对"不触发肯定回复', r4.indexOf('你似乎很肯定') < 0, true);
  // @大家 不再含"谁"："他是谁"不应触发大家回复
  const r5 = eliza.transform('他是谁');
  console.log('"他是谁" -> ' + r5);
  check('"谁"不触发大家回复', r5.indexOf('真的吗，') < 0, true);
  // 英文输入不被空格拆散
  const r6 = eliza.transform('What is your name?');
  console.log('"What is your name?" -> ' + r6);
  check('英文输入匹配 name 关键词', r6.indexOf('名字') >= 0, true);
}

console.log('\n========== 结果 ==========');
console.log('通过: ' + pass + ' / ' + (pass + fail));
process.exit(fail ? 1 : 0);
