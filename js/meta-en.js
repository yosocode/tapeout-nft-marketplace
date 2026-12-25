(function () {
  "use strict";
  // TapeCode-Test1 metadata (tier names, trait names, trait values, descriptions) is written in Chinese.
  // In English mode it is shown in English; in Chinese mode the original Chinese text is kept.
  var EN = {
    // tiers and trait names
    "稀有等级": "Rarity tier", "普通": "Common", "稀有": "Rare", "史诗": "Epic", "传奇": "Legendary", "独立设计": "Independent design",
    "设计主题": "Design theme", "背景色系": "Background color", "头部造型": "Head style", "头部颜色": "Head color",
    "眼睛形态": "Eye style", "面部装备": "Face gear", "主要穿着": "Outfit", "服装颜色": "Outfit color",
    "耳部装备": "Ear gear", "随身配饰": "Accessories", "伙伴": "Companion", "特效类型": "Effects", "头饰": "Headwear",
    "手持／背负物": "Held or carried item",
    // themes
    "未来科技": "Future tech", "元素能量": "Elemental energy", "荒野冒险": "Wilderness adventure", "暗黑异变": "Dark mutation",
    "未来竞技": "Future sports", "古典神话": "Classical mythology", "未来时装": "Future fashion", "战术机甲": "Tactical mecha",
    "民族文化": "Ethnic culture", "星际幻想": "Interstellar fantasy", "兽系幻想": "Beast fantasy", "动漫英雄": "Anime hero",
    // colors
    "蓝色": "Blue", "黄色": "Yellow", "青色": "Cyan", "金色": "Gold", "紫色": "Purple", "多色": "Multicolor", "粉色": "Pink",
    "红色": "Red", "棕色": "Brown", "橙色": "Orange", "灰色": "Gray", "绿色": "Green", "场景": "Scene", "白色": "White",
    "银色": "Silver", "黑色": "Black",
    // head
    "头盔": "Helmet", "短发": "Short hair", "束发／编发": "Tied or braided hair", "飘带造型": "Ribbon style", "卷发": "Curly hair",
    "长发": "Long hair", "特殊造型": "Special style", "其他": "Other",
    // eyes, face
    "条形眼": "Slit eyes", "发光眼": "Glowing eyes", "上挑眼": "Upturned eyes", "圆形眼": "Round eyes", "特殊形状眼": "Special-shaped eyes",
    "无": "None", "护目镜": "Goggles", "面罩": "Mask", "眼镜": "Glasses", "特殊面饰": "Special face piece",
    // outfit
    "战术背心": "Tactical vest", "外套": "Jacket", "战术／军装": "Tactical or military uniform", "装甲": "Armor", "传统服饰": "Traditional clothing",
    "披风／披肩": "Cape or shawl", "运动服": "Sportswear", "针织衫": "Knitwear", "T恤": "T-shirt", "衬衫": "Shirt",
    // ears, accessories, companions, effects, headwear, held items
    "耳机": "Headphones", "耳饰": "Earrings", "机械耳部装置": "Mechanical ear device",
    "徽章／标识": "Badge or emblem", "机械装置": "Mechanical device", "穿戴配件": "Wearable accessory", "装饰配件": "Decorative accessory", "首饰": "Jewelry",
    "动物伙伴": "Animal companion", "机械伙伴": "Mechanical companion", "能量伙伴": "Energy companion",
    "光带": "Light band", "发光": "Glow", "闪电": "Lightning", "冰雪": "Ice and snow", "火焰": "Fire", "烟雾": "Smoke", "粒子": "Particles",
    "水效果": "Water effect", "光环": "Halo",
    "装饰头饰": "Decorative headwear", "帽子": "Hat", "头带／头巾": "Headband or scarf", "冠饰": "Crown", "角饰": "Horns",
    "武器": "Weapon", "球类": "Ball", "扇子": "Fan"
  };
  var CJK = /[\u3400-\u9fff\uf900-\ufaff]/;
  function isZh() { return !!(window.TNMI18N && TNMI18N.lang && TNMI18N.lang() === "zh"); }
  function part(p) {
    var t = p.trim();
    if (EN[t] != null) return EN[t];
    return t;
  }
  function text(v) {
    if (v == null) return v;
    var s = String(v);
    if (isZh() || !CJK.test(s)) return s;
    var out = s.split(/([；;])/).map(function (x) { return /^[；;]$/.test(x) ? ", " : part(x); }).join("");
    // Unknown Chinese term: keep it readable rather than showing raw Chinese on the English page.
    if (CJK.test(out)) out = out.replace(/[\u3400-\u9fff\uf900-\ufaff]+/g, "Other");
    return out;
  }
  function description(d) {
    if (d == null) return d;
    var s = String(d);
    if (isZh()) {
      return s.replace(/An avatar bound to a pure circuit netlist\.\s*查看网表\s*\/\s*View netlist\s*:/g, "与纯电路网表绑定的头像。查看网表：")
        .replace(/An avatar bound to a pure circuit netlist\./g, "与纯电路网表绑定的头像。")
        .replace(/Excluded from committed active TokenSet\.\s*No netlist or mining eligibility assigned\./g, "不在已提交的有效 TokenSet 中，未分配网表或挖矿资格。");
    }
    return s.replace(/\s*查看网表\s*\/\s*View netlist/g, " View netlist").replace(/查看网表/g, "View netlist");
  }
  window.TNMMETA = { text: text, description: description, dict: EN };
})();
