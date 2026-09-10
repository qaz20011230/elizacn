/*
  validate_cn.js - 中文版 ELIZA 数据完整性验证器（发布前质量保障）
  校验：
  1. 关键词重复
  2. @组 引用存在性
  3. decomp 参数数量 vs reasmb (n) 引用范围
  4. goto 跳转目标存在性
  5. 空回复列表 / 空 decomp
  6. pres / posts 成对
  运行: node validate_cn.js
*/
'use strict';

const data = require('./elizacndata.js');

const errors = [];
const warnings = [];

const keys = new Set(data.cnKeywords.map(k => k[0]));
const groups = new Set(Object.keys(data.cnSynons));
const gotoResolve = k => keys.has(k) || keys.has('@' + k);

// 1. 关键词重复
const seen = {};
data.cnKeywords.forEach((kw, i) => {
  if (seen[kw[0]] !== undefined) errors.push(`重复关键词 "${kw[0]}"（第 ${seen[kw[0]]} 与第 ${i} 项）`);
  seen[kw[0]] = i;
  if (typeof kw[1] !== 'number') errors.push(`关键词 "${kw[0]}" rank 非数字`);
  if (!Array.isArray(kw[2]) || !kw[2].length) errors.push(`关键词 "${kw[0]}" 无 decomp`);
});

// 2-5. 逐 decomp / reasmb 校验
data.cnKeywords.forEach(kw => {
  const [key, rank, decomps] = kw;

  if (key.charAt(0) === '@' && !groups.has(key.substring(1))) {
    errors.push(`关键词 "${key}" 引用了不存在的组`);
  }

  decomps.forEach((d, di) => {
    const decomp = d[0];
    const reasms = d[1];
    const label = `[${key}] decomp#${di} "${decomp}"`;

    if (!Array.isArray(reasms) || !reasms.length) {
      errors.push(`${label} 回复列表为空`);
      return;
    }

    // 解析参数数量（与引擎 _compilePattern 规则一致）
    let pat = decomp.charAt(0) === '$' ? decomp.replace(/^\$\s*/, '') : decomp;
    let nparams = 0;
    pat.split(' ').filter(w => w !== '').forEach(w => {
      if (w === '*') { nparams++; return; }
      if (w.charAt(0) === '@') {
        nparams++;
        if (!groups.has(w.substring(1))) errors.push(`${label} 引用不存在的组 "@${w.substring(1)}"`);
        return;
      }
      const starFront = w.charAt(0) === '*';
      const starBack = w.charAt(w.length - 1) === '*';
      if (starFront) nparams++;
      if (starBack) nparams++;
      const core = w.replace(/^\*+/, '').replace(/\*+$/, '');
      if (!core) warnings.push(`${label} 词条 "${w}" 为空`);
    });

    reasms.forEach(r => {
      if (typeof r !== 'string' || !r.length) {
        errors.push(`${label} 存在空回复`);
        return;
      }
      if (r.indexOf('goto ') === 0) {
        const target = r.substring(5).trim();
        if (!gotoResolve(target)) errors.push(`${label} goto 目标不存在: "${target}"`);
        return;
      }
      const refs = [...r.matchAll(/\((\d+)\)/g)];
      refs.forEach(m => {
        const n = parseInt(m[1], 10);
        if (n < 1 || n > nparams) {
          errors.push(`${label} 回复 "${r}" 引用 (${n})，但模式只有 ${nparams} 个参数`);
        }
      });
      // 残留 goto（非开头）
      if (/goto /.test(r)) warnings.push(`${label} 回复中 goto 不在行首: "${r}"`);
    });
  });
});

// 6. pres / posts / 基础数组
if (data.cnPres.length % 2) errors.push('cnPres 长度非偶数');
if (data.cnPosts.length % 2) errors.push('cnPosts 长度非偶数');
if (!data.cnInitials.length) errors.push('cnInitials 为空');
if (!data.cnFinals.length) errors.push('cnFinals 为空');
if (!data.cnQuits.length) errors.push('cnQuits 为空');
data.cnSynons && Object.entries(data.cnSynons).forEach(([g, arr]) => {
  if (!arr.length) errors.push(`同义词组 "@${g}" 为空`);
});

console.log(`关键词 ${data.cnKeywords.length} 个，同义词组 ${groups.size} 个`);
if (warnings.length) {
  console.log('\n--- 警告 ---');
  warnings.forEach(w => console.log('  [WARN] ' + w));
}
if (errors.length) {
  console.log('\n--- 错误 ---');
  errors.forEach(e => console.log('  [ERROR] ' + e));
  console.log(`\n验证失败：${errors.length} 个错误`);
  process.exit(1);
} else {
  console.log('\n验证通过：无错误');
  process.exit(0);
}
