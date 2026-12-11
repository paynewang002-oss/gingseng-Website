import { readFile } from 'node:fs/promises';
import { marked } from 'marked';
import { languages } from './ui.mjs';

export const blogUi = {
  en: { nav: 'Blog', title: 'The ginseng journal', intro: 'Explore ginseng species, forest cultivation, compounds, harvest age, grades, root quality, origin and processing.', related: 'Related articles', byline: 'Changbaishan Ginseng editorial team', photo: 'Original photography from our image library. Botanical and root details illustrate the subject; they do not certify age, wild origin, composition or the absence of sugar treatment.', note: 'Editorial context: six-year roots are a common premium specification, not a universal requirement for every Korean red ginseng product. Grading figures depend on the applicable standard; appearance and taste are clues, not proof of origin, age, additives or safety. Historic market shares and yield examples are not current quotations or universal conversion rates.' },
  ja: { nav: 'ブログ', title: '人参を知る読みもの', intro: '人参の種類、林下栽培、成分、収穫年数、等級、根の見方、産地、加工を学ぶ記事。', related: '関連記事', byline: 'Changbaishan Ginseng 編集部', photo: '自社の素材ライブラリーにある実写写真です。植物と根の姿は内容の参考であり、年数、野生の由来、成分、糖処理の有無を証明するものではありません。', note: '編集上の補足：6年根は代表的な高級品の仕様であり、すべての韓国紅参に共通する条件ではありません。等級の数値は適用規格に依存し、外観や味だけでは産地、年数、添加物、安全性を証明できません。過去の市場比率と歩留まりの例は、現在の価格や普遍的な換算率ではありません。' },
  ko: { nav: '블로그', title: '인삼을 알아가는 글', intro: '인삼의 종류, 임하재배, 성분, 수확 연수, 등급, 뿌리 품질, 산지, 가공을 다루는 안내서.', related: '관련 글', byline: 'Changbaishan Ginseng 편집팀', photo: '자체 소재 라이브러리의 실제 사진입니다. 식물과 뿌리 모습은 내용 이해를 위한 것으로 연수, 야생 이력, 성분, 당 처리 여부를 증명하지 않습니다.', note: '편집 참고: 6년근은 대표적인 고급 제품의 사양이지 모든 한국 홍삼의 공통 요건이 아닙니다. 등급 수치는 적용 규격에 따르며 외관과 맛만으로 산지, 연수, 첨가물, 안전성을 증명할 수 없습니다. 과거 시장 비율과 수율 예시는 현재 가격이나 보편적 환산율이 아닙니다.' },
  'zh-Hans': { nav: '博客', title: '人参选购与产地笔记', intro: '从皂苷、参龄、分级到实物鉴别、长白山产地与红参加工，读懂手里的那支参。', related: '相关阅读', byline: 'Changbaishan Ginseng 编辑团队', photo: '图片来自自有素材库实拍，用于介绍植物与根部形态，不证明参龄、野生身份、成分含量或是否经过糖处理。', note: '编辑说明：六年根是常见的高端产品规格，并非所有韩国红参的统一门槛；分级数值须核对具体适用标准。外观、掰折与口味只是线索，不能证明产地、确切年数、添加物或安全性。历史市场比例与加工出率示例不代表当前报价或通用换算率。林下栽培与野生人参应明确区分，施肥、用药与采挖年份均以记录为准。' },
  'zh-Hant': { nav: '部落格', title: '人參選購與產地筆記', intro: '從皂苷、參齡、分級到實物鑑別、長白山產地與紅參加工，讀懂手裡的那支參。', related: '延伸閱讀', byline: 'Changbaishan Ginseng 編輯團隊', photo: '圖片來自自有素材庫實拍，用於介紹植物與根部形態，不證明參齡、野生身分、成分含量或是否經過糖處理。', note: '編輯說明：六年根是常見的高端產品規格，並非所有韓國紅參的統一門檻；分級數值須核對具體適用標準。外觀、掰折與口味只是線索，不能證明產地、確切年數、添加物或安全性。歷史市場比例與加工出率示例不代表當前報價或通用換算率。林下栽培與野生人參應明確區分，施肥、用藥與採挖年份均以紀錄為準。' }
};
const manifest = JSON.parse(await readFile(new URL('./blog/manifest.json', import.meta.url), 'utf8'));
const plain = text => text.replace(/\*|\[|\]|>/g, '').replace(/\([^)]*\)/g, '').trim();
export const blogArticles = await Promise.all(manifest.map(async entry => {
  const translations = Object.fromEntries(await Promise.all(languages.map(async language => {
    const directory = language.code.toLowerCase();
    const markdown = await readFile(new URL(`./blog/${directory}/${entry.slug}.md`, import.meta.url), 'utf8');
    const [heading, ...lines] = markdown.trim().split('\n');
    if (!heading.startsWith('# ') || lines.join('').length < 1000) throw new Error(`Incomplete blog translation: ${directory}/${entry.slug}`);
    const title = heading.slice(2);
    const summary = lines.find(line => line.startsWith('> '));
    const description = language.code === 'en' ? entry.description : plain(summary || title).replace(/^.*?[：:]\s*/, '').slice(0, 180);
    const body = marked.parse(lines.join('\n'), { gfm: true }).replace(/href="\/(blog|knowledge|products)\//g, (_, section) => `href="${language.path}${section === 'blog' ? 'knowledge' : section}/`);
    // Questions and answers are copied from the visible Markdown, never invented.
    const faq = lines.join('\n').split('## Frequently asked questions')[1]?.split('\n---')[0] || '';
    const questions = [...faq.matchAll(/\*\*([^\n*]+\?)\*\*\n([^\n]+)/g)].map(match => ({ '@type': 'Question', name: plain(match[1]), acceptedAnswer: { '@type': 'Answer', text: plain(match[2]) } }));
    return [language.code, { photoAlt: entry.photoAlt?.[language.code] || blogUi[language.code].photo, photoCaption: entry.photoCaptions?.[language.code] || blogUi[language.code].photo, title, seoTitle: language.code === 'en' ? entry.seoTitle : title, description, body, questions }];
  })));
  return { ...entry, kind: 'blog', translations };
}));
