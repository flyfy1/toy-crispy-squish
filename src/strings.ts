// Crispy Squish: this toy's own interface text in five languages (toy-specific, not a shared file).
// The text every toy shares (names for the More menu, Share, About) lives in i18n.ts; this toy's name
// stays here until it is live.

const en = {
  name_crunch: "Crispy Squish",
  desc_crunch: "A glossy wax-dipped ball on a pastel mat. Press and hold: the shell crackles, plates snap off and the soft filling squeezes out. Then you get another one, free. A tiny stress-relief toy, no sign-up.",
  hint_crunch: "Press and hold",
  share_crunch: "Crack the wax shell off a squishy. It lasts about three seconds:",
  share_crunch_stat: "I crushed {n} crispy squishies and saved ${m}. Fastest: {t} s.",
  crunch_ledger: "{n} crushed · ${m} saved",
  crunch_toast: "{t} seconds. In a shop that was $3.",
  crunch_toast_label: "Crushed in {t} seconds. Feel better?",
  crunch_best: "A new record, for what it is worth.",
  crunch_tenth: "That is ${m} of wax you did not buy.",
  crunch_pretty: "Too pretty to crush?",
  crunch_pretty2: "It is not getting any younger.",
  crunch_placeholder: "Write a name on it",
  crunch_next: "New one",
  crunch_cross: "Want one that lasts? squish.integ.life",
  crunch_unit: "3",
}

const zhCN: typeof en = {
  name_crunch: "脆皮捏捏",
  desc_crunch: "一颗亮晶晶的蜡壳小球，放在粉色垫子上。按住它：蜡壳噼啪裂开，一片片崩掉，里面软乎乎的馅挤出来。捏完再来一个，不要钱。打开即玩的解压小玩具。",
  hint_crunch: "按住，捏碎它",
  share_crunch: "把捏捏的蜡壳捏碎，大概三秒：",
  share_crunch_stat: "我捏碎了 {n} 个脆皮捏捏，省下 ¥{m}，最快 {t} 秒。",
  crunch_ledger: "捏碎 {n} 个 · 省下 ¥{m}",
  crunch_toast: "{t} 秒。线下这一下 30 块。",
  crunch_toast_label: "{t} 秒捏碎。好点了吗？",
  crunch_best: "新纪录。虽然没什么用。",
  crunch_tenth: "{n} 个了。{m} 块钱的蜡，一分没花。",
  crunch_pretty: "舍不得捏？",
  crunch_pretty2: "放着也不会升值。",
  crunch_placeholder: "在上面写个名字",
  crunch_next: "再来一个",
  crunch_cross: "想要一个捏不坏的？squish.integ.life",
  crunch_unit: "30",
}

const es: typeof en = {
  name_crunch: "Bolita Crujiente",
  desc_crunch: "Una bolita brillante bañada en cera sobre una alfombrilla pastel. Mantén pulsado: la cáscara cruje, las placas saltan y el relleno blandito asoma. Luego te dan otra, gratis. Un juguete antiestrés, sin registro.",
  hint_crunch: "Mantén pulsado",
  share_crunch: "Rompe la cáscara de cera de una bolita blandita. Dura unos tres segundos:",
  share_crunch_stat: "He aplastado {n} bolitas crujientes y me he ahorrado {m} €. Récord: {t} s.",
  crunch_ledger: "{n} aplastadas · {m} € ahorrados",
  crunch_toast: "{t} segundos. En tienda, 3 €.",
  crunch_toast_label: "Aplastada en {t} segundos. ¿Mejor?",
  crunch_best: "Nuevo récord. Para lo que sirve.",
  crunch_tenth: "Van {n}. {m} € de cera que no has comprado.",
  crunch_pretty: "¿Te da pena aplastarla?",
  crunch_pretty2: "No va a mejorar con el tiempo.",
  crunch_placeholder: "Ponle un nombre",
  crunch_next: "Otra",
  crunch_cross: "¿Quieres una que dure? squish.integ.life",
  crunch_unit: "3",
}

const fr: typeof en = {
  name_crunch: "Boule Croustillante",
  desc_crunch: "Une boule brillante trempée dans la cire, posée sur un tapis pastel. Appuie longtemps : la coque crépite, les plaques sautent et la garniture toute molle ressort. Ensuite, une autre, gratuite. Un petit jouet anti-stress, sans inscription.",
  hint_crunch: "Appuie et maintiens",
  share_crunch: "Casse la coque de cire d’une boule toute molle. Ça dure trois secondes :",
  share_crunch_stat: "J’ai écrasé {n} boules croustillantes et économisé {m} €. Record : {t} s.",
  crunch_ledger: "{n} écrasées · {m} € économisés",
  crunch_toast: "{t} secondes. En boutique, 3 €.",
  crunch_toast_label: "Écrasée en {t} secondes. Ça va mieux ?",
  crunch_best: "Nouveau record. Pour ce que ça vaut.",
  crunch_tenth: "Et de {n}. {m} € de cire que vous n’avez pas achetés.",
  crunch_pretty: "Trop jolie pour l’écraser ?",
  crunch_pretty2: "Elle ne prendra pas de valeur.",
  crunch_placeholder: "Écrivez un nom dessus",
  crunch_next: "Une autre",
  crunch_cross: "Une qui ne casse pas ? squish.integ.life",
  crunch_unit: "3",
}

const ja: typeof en = {
  name_crunch: "パリパリにぎにぎ",
  desc_crunch: "パステルのマットに、つやつやのロウでコーティングしたボール。長押しすると殻がパリパリ割れて、かけらが落ち、中のやわらかい詰め物がむにゅっと出てくる。終わったら次のボールを無料でどうぞ。登録不要のストレス解消おもちゃ。",
  hint_crunch: "長押しでつぶす",
  share_crunch: "ロウの殻をパリッと割るだけ。だいたい 3 秒：",
  share_crunch_stat: "パリパリにぎにぎを {n} 個つぶして {m} 円の節約。最速 {t} 秒。",
  crunch_ledger: "{n} 個つぶした · {m} 円の節約",
  crunch_toast: "{t} 秒。お店なら 500 円。",
  crunch_toast_label: "{t} 秒でつぶした。すっきりした？",
  crunch_best: "新記録。何の役にも立ちませんが。",
  crunch_tenth: "{n} 個目。{m} 円分のロウ、買わずに済みました。",
  crunch_pretty: "もったいなくて、つぶせない？",
  crunch_pretty2: "置いておいても値上がりしません。",
  crunch_placeholder: "名前を書く",
  crunch_next: "もう一個",
  crunch_cross: "こわれないのもあります　squish.integ.life",
  crunch_unit: "500",
}

export default { en, 'zh-CN': zhCN, es, fr, ja }
