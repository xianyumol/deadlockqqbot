/**
 * prepare-words.js
 * 用途：将 tencent-sensitive-words 词库清洗为 Koishi text-censor 可用的 JSON 数组
 * 用法：node prepare-words.js [词库文件名]
 * 示例：node prepare-words.js sensitive_words_lines.txt
 */

const fs = require('fs');
const path = require('path');

// ========== 可调参数 ==========
const MAX_LEN = 20;      // 词条最大长度，超过则丢弃（防 mint-filter 爆栈的关键）
const MIN_LEN = 2;       // 词条最小长度，单字符误伤太高，直接丢掉
const OUTPUT_FILE = 'sensitive-words.json';
// =============================

// 读取命令行传入的词库文件名，默认用 lines 版
const inputFile = process.argv[2] || 'sensitive_words_lines.txt';
const inputPath = path.resolve(__dirname, inputFile);
const outputPath = path.resolve(__dirname, OUTPUT_FILE);

if (!fs.existsSync(inputPath)) {
  console.error(`❌ 找不到词库文件：${inputPath}`);
  console.error('   请确认已下载 tencent-sensitive-words 仓库，并把 txt 放在本脚本同目录下');
  process.exit(1);
}

console.log(`📖 正在读取：${inputFile}`);
const raw = fs.readFileSync(inputPath, 'utf-8');

// 自适应分隔符：
// - sensitive_words_lines.txt 是换行分隔
// - sensitive_words.txt 是中文顿号「、」分隔
// 这里自动判断：如果换行后行数很少但顿号很多，就按顿号切
const lineCount = raw.split('\n').length;
const dunCount = (raw.match(/、/g) || []).length;
const separator = (lineCount < 100 && dunCount > 1000) ? '、' : '\n';
console.log(`🔍 自动识别分隔符：${separator === '\n' ? '换行' : '顿号、'}`);

// 清洗流程
const rawList = raw.split(separator).map(w => w.trim()).filter(Boolean);
console.log(`📊 原始词条数：${rawList.length}`);

const cleaned = rawList
  // 1. 长度过滤：去掉单字符 + 超长词（防爆栈核心）
  .filter(w => w.length >= MIN_LEN && w.length <= MAX_LEN)
  // 2. 去掉纯符号词（如 "&"、"Ｙ" 这类无意义单符号或纯标点）
  .filter(w => /[\u4e00-\u9fa5a-zA-Z0-9]/.test(w))
  // 3. 去重（保留首次出现顺序）
  .filter((w, i, arr) => arr.indexOf(w) === i);

console.log(`✅ 清洗后词条数：${cleaned.length}（丢弃 ${rawList.length - cleaned.length} 条）`);

// 统计一下被丢掉的超长词，方便你确认 MAX_LEN 是否合理
const tooLong = rawList.filter(w => w.length > MAX_LEN);
if (tooLong.length > 0) {
  console.log(`\n⚠️  被丢弃的超长词条示例（共 ${tooLong.length} 条，最长 ${Math.max(...tooLong.map(w => w.length))} 字）：`);
  tooLong.slice(0, 5).forEach(w => console.log(`   [${w.length}字] ${w.slice(0, 40)}...`));
}

// 输出 JSON
fs.writeFileSync(outputPath, JSON.stringify(cleaned, null, 2), 'utf-8');
console.log(`\n💾 已生成：${outputPath}`);
console.log(`   把这个文件放到 koishi 项目的 data/ 目录，然后在 koishi.config.js 里 require 进来即可`);