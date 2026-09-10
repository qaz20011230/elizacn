/*
  elizacn.js v.1.0 - 现代中文版 ELIZA 引擎
  ELIZA 是世界上第一个聊天机器人，1966 年由 Joseph Weizenbaum 在 MIT
  Project MAC 上以 MAD-SLIP 实现（IBM 7094）。
  cf: Weizenbaum, "ELIZA - A Computer Program For the Study of Natural
      Language Communication Between Man and Machine",
      Communications of the ACM, Vol.9, #1 (Jan 1966): p.36-45.

  本实现为规则引擎的中文重写：
  - 中文无空格分词，采用内置词典前向最大匹配（FMM）
  - 关键词按 rank 降序匹配，decomp 模式在 token 序列上回溯匹配
  - 语法沿用 canonical 形式：
      decomp:  * 通配符 / @组名 同义词组 / 词条（空格分隔），
               "$" 前缀（decomp 首字符）= 仅入记忆不回复
      reasmb:  (n) 插入第 n 个捕获参数 / "goto 关键词" 跳转
  - pres 输入归一化 / posts 捕获参数代词翻转（我<->你）
  - 记忆队列：无匹配时旧话重提（如"恶霸们"回到"你的男朋友"）

  synopsis:
      var eliza = new ElizaCN();            // 或 new ElizaCN(true) 复现模式
      var initial = eliza.getInitial();
      var reply = eliza.transform(输入文本);
      if (eliza.quit) { }  // 输入为退出词：返回告别语
      变量 eliza.quit 为 true 表示输入是退出词；
      transform() 此时返回告别语，也可用 eliza.getFinal() 获取。
      eliza.reset() 重置记忆与状态。
      eliza.fallback 在 transform() 后为 true 表示走了兜底回复（可触发 LLM）。
*/

function ElizaCN(noRandomFlag) {
	this.noRandom = (noRandomFlag) ? true : false;
	this.memSize = 20;
	this.version = "1.0 (中文版)";
	this.fallback = false;
	if (!this._dataParsed) this._init();
	this.reset();
}

ElizaCN.prototype._dataParsed = false;

// ---------- 数据初始化 ----------

ElizaCN.prototype._init = function() {
	var g = (typeof globalThis !== 'undefined') ? globalThis :
	        (typeof self !== 'undefined') ? self : this;

	// 读取数据（缺失时安装空结构，避免报错）
	var kw = (g.cnKeywords && g.cnKeywords.length) ? g.cnKeywords : [["xnone", 0, [["*", ["我不太确定我完全理解你的意思。"]]]]];
	var pres = (g.cnPres && g.cnPres.length) ? g.cnPres : [];
	var posts = (g.cnPosts && g.cnPosts.length) ? g.cnPosts : [];
	var synons = (g.cnSynons && typeof g.cnSynons == 'object') ? g.cnSynons : {};
	var quits = (g.cnQuits && g.cnQuits.length) ? g.cnQuits : [];

	// pres / posts 按词长降序（先长后短替换）
	var byLenDesc = function(a, b) { return b[0].length - a[0].length; };
	var presArr = [];
	for (var i = 0; i < pres.length; i += 2) presArr.push([pres[i], pres[i+1]]);
	presArr.sort(byLenDesc);
	ElizaCN.prototype._presHash = {};
	for (var i = 0; i < presArr.length; i++) ElizaCN.prototype._presHash[presArr[i][0]] = presArr[i][1];

	var postsArr = [];
	for (var i = 0; i < posts.length; i += 2) postsArr.push([posts[i], posts[i+1]]);
	postsArr.sort(byLenDesc);
	ElizaCN.prototype._postsHash = {};
	for (var i = 0; i < postsArr.length; i++) ElizaCN.prototype._postsHash[postsArr[i][0]] = postsArr[i][1];

	// 同义词组 -> hash
	ElizaCN.prototype._synonHash = {};
	for (var name in synons) {
		var h = {};
		for (var j = 0; j < synons[name].length; j++) h[synons[name][j]] = true;
		ElizaCN.prototype._synonHash[name] = h;
	}

	// 退出词 hash
	ElizaCN.prototype._quitHash = {};
	for (var i = 0; i < quits.length; i++) ElizaCN.prototype._quitHash[quits[i]] = true;

	// 构建词典（FMM 用）：收集关键词、decomp 词条、同义词、pres/posts 的全部词
	ElizaCN.prototype._lexHash = {};
	var addWord = function(w) { if (w) ElizaCN.prototype._lexHash[w] = true; }.bind(this);
	for (var k = 0; k < kw.length; k++) {
		var key = kw[k][0];
		if (key.charAt(0) == '@') key = key.substring(1);
		addWord(key);
		var decomps = kw[k][2];
		for (var i = 0; i < decomps.length; i++) {
			var pat = decomps[i][0];
			if (pat.charAt(0) == '$') pat = pat.substring(1);
			var parts = pat.split(' ');
			for (var p = 0; p < parts.length; p++) {
				var w = parts[p];
				if (w == '*' || w == '') continue;
				if (w.charAt(0) == '@') { addWord(w.substring(1)); continue; }
				// 处理 "词*" / "*词" 后缀通配
				if (w.charAt(w.length-1) == '*') w = w.substring(0, w.length-1);
				else if (w.charAt(0) == '*') w = w.substring(1);
				addWord(w);
			}
		}
	}
	for (var name in synons) {
		addWord(name);
		for (var j = 0; j < synons[name].length; j++) addWord(synons[name][j]);
	}
	for (var i = 0; i < presArr.length; i++) { addWord(presArr[i][0]); addWord(presArr[i][1]); }
	for (var i = 0; i < postsArr.length; i++) { addWord(postsArr[i][0]); addWord(postsArr[i][1]); }

	// 计算最长词长（FMM 上限）
	ElizaCN.prototype._maxWordLen = 1;
	for (var w in ElizaCN.prototype._lexHash) {
		if (w.length > ElizaCN.prototype._maxWordLen) ElizaCN.prototype._maxWordLen = w.length;
	}

	// 编译关键词：保存原始索引（排序稳定用），编译 decomp 为 token 模式
	ElizaCN.prototype._keywords = [];
	for (var k = 0; k < kw.length; k++) {
		var rule = kw[k];
		var idx = k;
		var decomps = rule[2];
		var compiled = [];
		for (var i = 0; i < decomps.length; i++) {
			var pat = decomps[i][0];
			var memflag = false;
			if (pat.charAt(0) == '$') {
				pat = pat.replace(/^\$\s*/, '');
				memflag = true;
			}
			compiled.push({
				pattern: this._compilePattern(pat),
				reasms: decomps[i][1],
				memflag: memflag,
				orig: i
			});
		}
		ElizaCN.prototype._keywords.push({
			key: rule[0],
			rank: rule[1],
			orig: idx,
			decomps: compiled
		});
	}

	// 按 rank 降序、原索引升序排序
	ElizaCN.prototype._keywords.sort(function(a, b) {
		if (a.rank != b.rank) return b.rank - a.rank;
		return a.orig - b.orig;
	});

	ElizaCN.prototype._dataParsed = true;
};

// 编译 decomp 字符串 -> token 模式数组（支持 "词*" 后缀通配）
ElizaCN.prototype._compilePattern = function(pat) {
	var parts = pat.split(' ');
	var mode = [];
	for (var i = 0; i < parts.length; i++) {
		var w = parts[i];
		if (w == '') continue;
		if (w == '*') { mode.push('*'); continue; }
		if (w.charAt(0) == '@') { mode.push('@' + w.substring(1)); continue; }
		var starFront = (w.charAt(0) == '*');
		var starBack = (w.charAt(w.length-1) == '*');
		var core = w.replace(/^\*+/, '').replace(/\*+$/, '');
		if (starFront) mode.push('*');
		if (core) mode.push(core);
		if (starBack) mode.push('*');
	}
	return mode;
};

// ---------- 状态管理 ----------

ElizaCN.prototype.reset = function() {
	this.quit = false;
	this.fallback = false;
	this.mem = [];
	this.lastchoice = [];
	for (var k = 0; k < ElizaCN.prototype._keywords.length; k++) {
		this.lastchoice[k] = [];
		for (var i = 0; i < ElizaCN.prototype._keywords[k].decomps.length; i++) {
			this.lastchoice[k][i] = -1;
		}
	}
};

// ---------- 分词 ----------

// 前向最大匹配（FMM）：优先切出词典中最长的词
ElizaCN.prototype._tokenize = function(text) {
	var tokens = [];
	var i = 0, n = text.length;
	while (i < n) {
		var ch = text.charAt(i);
		if (ch == ' ' || ch == '\t' || ch == '\n' || ch == '\r') { i++; continue; }
		// 连续 ASCII 字母/数字作为单个 token（英文输入）
		if ((ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || (ch >= '0' && ch <= '9')) {
			var j = i;
			while (j < n && /[A-Za-z0-9]/.test(text.charAt(j))) j++;
			tokens.push(text.substring(i, j).toLowerCase());
			i = j;
			continue;
		}
		// 词典最长匹配
		var matched = null;
		var maxLen = Math.min(ElizaCN.prototype._maxWordLen, n - i);
		for (var len = maxLen; len >= 2; len--) {
			var w = text.substr(i, len);
			if (ElizaCN.prototype._lexHash[w]) { matched = w; break; }
		}
		if (matched) { tokens.push(matched); i += matched.length; }
		else { tokens.push(ch); i++; }
	}
	return tokens;
};

// pres 归一化（token 级替换，天然避免"妈妈"->"妈妈妈妈"类重叠）
ElizaCN.prototype._applyPres = function(tokens) {
	var out = [];
	for (var i = 0; i < tokens.length; i++) {
		var w = tokens[i];
		if (this._presHash[w]) w = this._presHash[w];
		out.push(w);
	}
	return out;
};

// posts 代词翻转（token 级）
ElizaCN.prototype._applyPosts = function(tokens) {
	var out = [];
	for (var i = 0; i < tokens.length; i++) {
		var w = tokens[i];
		if (ElizaCN.prototype._postsHash[w]) w = ElizaCN.prototype._postsHash[w];
		out.push(w);
	}
	return out;
};

// ---------- 模式匹配 ----------

// 在 token 序列上匹配模式，成功返回捕获数组（* 与 @组 均为捕获）
ElizaCN.prototype._matchPattern = function(tokens, pattern) {
	var captures = [];
	var self = this;

	function rec(pi, ti) {
		if (pi >= pattern.length) return ti >= tokens.length;
		var p = pattern[pi];
		if (p == '*') {
			// 贪婪回溯：先尝试最长捕获
			for (var end = tokens.length; end >= ti; end--) {
				captures.push(tokens.slice(ti, end));
				if (rec(pi + 1, end)) return true;
				captures.pop();
			}
			return false;
		}
		if (ti >= tokens.length) return false;
		if (p.charAt(0) == '@') {
			var grp = self._synonHash[p.substring(1)];
			if (grp && grp[tokens[ti]]) {
				captures.push([tokens[ti]]);
				if (rec(pi + 1, ti + 1)) return true;
				captures.pop();
			}
			return false;
		}
		if (tokens[ti] == p) return rec(pi + 1, ti + 1);
		return false;
	}

	return rec(0, 0) ? captures : null;
};

// 句子 token 序列是否包含关键词（支持 @组 关键词）
ElizaCN.prototype._tokensHave = function(tokens, key) {
	var group = null;
	if (key.charAt(0) == '@') {
		group = ElizaCN.prototype._synonHash[key.substring(1)];
		if (!group) return false;
	}
	for (var i = 0; i < tokens.length; i++) {
		if (group) { if (group[tokens[i]]) return true; }
		else if (tokens[i] == key) return true;
	}
	return false;
};

// ---------- 规则执行 ----------

ElizaCN.prototype.transform = function(text) {
	var rpl = '';
	this.quit = false;
	this.fallback = false;

	// 清洗文本：标点/停顿/转折词统一为句分隔（空格保留，英文单词依赖空格切分）
	text = String(text || '');
	text = text.replace(/[“”"'‘’«»【】\[\]()（）{}]/g, ' ');
	text = text.replace(/[，。！？；、：,.!?;:…]+|[\r\n\t]+/g, '.');
	text = text.replace(/ {2,}/g, ' ').replace(/(^\s+|\s+$)/g, '');
	text = text.replace(/(但是|但)\s*/g, '.');
	text = text.replace(/\.{2,}/g, '.');

	// 按句处理
	var parts = text.split('.');
	for (var i = 0; i < parts.length; i++) {
		var part = parts[i];
		if (part == '') continue;
		// 退出词
		if (this._quitHash[part]) {
			this.quit = true;
			return this.getFinal();
		}
		// 分词 + pres 归一化
		this.tokens = this._applyPres(this._tokenize(part));
		// 关键词按 rank 遍历
		for (var k = 0; k < ElizaCN.prototype._keywords.length; k++) {
			var key = ElizaCN.prototype._keywords[k].key;
			if (this._tokensHave(this.tokens, key)) {
				rpl = this._execRule(k);
			}
			if (rpl != '') return rpl;
		}
	}

	// 无匹配：尝试记忆
	rpl = this._memGet();
	// 记忆也空：xnone 兜底
	if (rpl == '') {
		this.tokens = [];
		this.fallback = true;
		var k = this._getRuleIndexByKey('xnone');
		if (k >= 0) rpl = this._execRule(k);
	}
	return (rpl != '') ? rpl : '我一时不知该说什么。';
};

ElizaCN.prototype._execRule = function(k) {
	var rule = ElizaCN.prototype._keywords[k];
	var decomps = rule.decomps;
	var tokens = this.tokens;

	for (var i = 0; i < decomps.length; i++) {
		var m = this._matchPattern(tokens, decomps[i].pattern);
		if (m != null) {
			var reasmbs = decomps[i].reasms;
			if (!reasmbs || !reasmbs.length) continue;  // 防御：空回复列表跳过
			var memflag = decomps[i].memflag;
			// 选句：随机 或 循环轮换（noRandom 复现模式）
			var ri = (this.noRandom) ? 0 : Math.floor(Math.random() * reasmbs.length);
			if (((this.noRandom) && (this.lastchoice[k][i] > ri)) || (this.lastchoice[k][i] == ri)) {
				ri = ++this.lastchoice[k][i];
				if (ri >= reasmbs.length) {
					ri = 0;
					this.lastchoice[k][i] = -1;
				}
			}
			else {
				this.lastchoice[k][i] = ri;
			}
			var rpl = reasmbs[ri];

			// goto 跳转
			if (rpl.indexOf('goto ') == 0) {
				var ki = this._getRuleIndexByKey(rpl.substring(5));
				if (ki >= 0) return this._execRule(ki);
			}

			// 参数替换 (n)，并对捕获内容做代词翻转
			rpl = rpl.replace(/\(([0-9]+)\)/g, (function(ms, n) {
				var idx = parseInt(n, 10) - 1;
				if (!m[idx]) return '';
				var flipped = this._applyPosts(m[idx]);
				return flipped.join('');
			}).bind(this));

			rpl = this._postTransform(rpl);
			if (memflag) this._memSave(rpl);
			else return rpl;
		}
	}
	return '';
};

ElizaCN.prototype._postTransform = function(s) {
	// 最终清理
	s = s.replace(/\s+/g, '');
	s = s.replace(/(\S)\?+$/, '$1？');
	s = s.replace(/(\S)\.+$/, '$1。');
	return s;
};

ElizaCN.prototype._getRuleIndexByKey = function(key) {
	for (var k = 0; k < this._keywords.length; k++) {
		var kk = this._keywords[k].key;
		if (kk == key) return k;
		if (kk.charAt(0) == '@' && kk.substring(1) == key) return k;
	}
	return -1;
};

// ---------- 记忆 ----------

ElizaCN.prototype._memSave = function(t) {
	this.mem.push(t);
	if (this.mem.length > this.memSize) this.mem.shift();
};

ElizaCN.prototype._memGet = function() {
	if (this.mem.length) {
		if (this.noRandom) return this.mem.shift();
		else {
			var n = Math.floor(Math.random() * this.mem.length);
			var rpl = this.mem[n];
			for (var i = n + 1; i < this.mem.length; i++) this.mem[i-1] = this.mem[i];
			this.mem.length--;
			return rpl;
		}
	}
	else return '';
};

// ---------- 开场 / 告别 ----------

ElizaCN.prototype.getFinal = function() {
	var g = (typeof globalThis !== 'undefined') ? globalThis :
	        (typeof self !== 'undefined') ? self : this;
	var finals = g.cnFinals;
	if (!finals || !finals.length) return '再见。';
	return finals[Math.floor(Math.random() * finals.length)];
};

ElizaCN.prototype.getInitial = function() {
	var g = (typeof globalThis !== 'undefined') ? globalThis :
	        (typeof self !== 'undefined') ? self : this;
	var initials = g.cnInitials;
	if (!initials || !initials.length) return '你好。请告诉我你的烦恼。';
	return initials[Math.floor(Math.random() * initials.length)];
};

// Node.js 兼容导出（浏览器中为全局变量）
if (typeof module !== 'undefined' && module.exports) {
	module.exports = ElizaCN;
}
