// Crispy Squish: this toy's own interface text in five languages (toy-specific, not a shared file).
// The text every toy shares (names for the More menu, Share, About) lives in i18n.ts / names.ts.
// The joke: three minutes in the fryer, three seconds in your hand.

const en = {
  name_crunch: "Crispy Squish",
  desc_crunch: "A crumb-fried squishy on greaseproof paper. Press and hold: the golden crust crackles, chunks snap off onto the paper and the soft milky filling squishes under your finger. Then a fresh one. A tiny stress-relief toy, no sign-up.",
  hint_crunch: "Press and hold",
  share_crunch: "A crispy fried crust over a soft filling. Press and hold, it is gone in about three seconds:",
  share_crunch_stat: "Crispy squishies cracked: {n}. Three minutes to fry, three seconds to crush:",
  crunch_count: "Cracked: {n}",
  crunch_done: "Three minutes in the fryer. {t} seconds in your hand.",
  crunch_eat: "Smells like it, too. Still a squishy. Do not eat it.",
  crunch_paper: "Time for fresh greaseproof paper.",
  crunch_pretty: "Too golden to crush?",
  crunch_next: "Fresh one",
}

const zhCN: typeof en = {
  name_crunch: "脆皮捏捏",
  desc_crunch: "一块裹满面包糠的脆皮捏捏，垫着吸油纸。按住它：金黄的脆壳咔嚓裂开，一块块掉在纸上，里面奶白软嫩的馅在指头下一鼓一鼓。捏完再上一块。打开即玩的解压小玩具。",
  hint_crunch: "按住，捏碎它",
  share_crunch: "外面一层脆皮，里面软乎乎。按住，三秒就没了：",
  share_crunch_stat: "脆皮捏捏已捏 {n} 块。炸三分钟，捏三秒：",
  crunch_count: "捏碎 {n} 块",
  crunch_done: "炸了三分钟，你捏了 {t} 秒。",
  crunch_eat: "闻着也香。但它是捏捏，不能吃。",
  crunch_paper: "吸油纸该换了。",
  crunch_pretty: "炸得太好看，舍不得捏？",
  crunch_next: "再来一块",
}

const es: typeof en = {
  name_crunch: "Crujiente y Blandito",
  desc_crunch: "Un blandito rebozado en pan rallado, sobre papel de horno. Mantén pulsado: la costra dorada cruje, los trozos caen al papel y el relleno lechoso cede bajo tu dedo. Luego otro recién hecho. Un juguete antiestrés, sin registro.",
  hint_crunch: "Mantén pulsado",
  share_crunch: "Costra crujiente, relleno blandito. Mantén pulsado y en tres segundos no queda nada:",
  share_crunch_stat: "Costras rotas: {n}. Tres minutos en la freidora, tres segundos en la mano:",
  crunch_count: "Rotos: {n}",
  crunch_done: "Tres minutos en la freidora. {t} segundos en tu mano.",
  crunch_eat: "Huele igual de bien. Sigue siendo un blandito. No se come.",
  crunch_paper: "Toca cambiar el papel.",
  crunch_pretty: "¿Demasiado dorado para aplastarlo?",
  crunch_next: "Otro",
}

const fr: typeof en = {
  name_crunch: "Croustillant Moelleux",
  desc_crunch: "Un squishy pané, posé sur du papier sulfurisé. Appuie longtemps : la croûte dorée craque, les morceaux tombent sur le papier et la garniture lactée s’écrase sous ton doigt. Puis un tout chaud. Un petit jouet anti-stress, sans inscription.",
  hint_crunch: "Appuie et maintiens",
  share_crunch: "Une croûte croustillante, un cœur tout mou. Appuie : trois secondes et il n’en reste rien :",
  share_crunch_stat: "Croûtes cassées : {n}. Trois minutes de friture, trois secondes à la main :",
  crunch_count: "Cassés : {n}",
  crunch_done: "Trois minutes dans la friteuse. {t} secondes dans ta main.",
  crunch_eat: "Ça sent bon aussi. Ça reste un squishy. Ne le mange pas.",
  crunch_paper: "Il est temps de changer le papier.",
  crunch_pretty: "Trop doré pour l’écraser ?",
  crunch_next: "Un autre",
}

const ja: typeof en = {
  name_crunch: "サクサクにぎにぎ",
  desc_crunch: "パン粉をまとったにぎにぎが、油取り紙の上に。長押しすると、きつね色の衣がサクッと割れてかけらが紙に落ち、中のミルク色の具が指の下でむにゅっとへこむ。終わったら揚げたてをもう一個。登録不要のストレス解消おもちゃ。",
  hint_crunch: "長押しでつぶす",
  share_crunch: "外はサクサク、中はふわふわ。長押しすると 3 秒でなくなる：",
  share_crunch_stat: "衣を割ったにぎにぎ：{n} 個。揚げるのに 3 分、つぶすのに 3 秒：",
  crunch_count: "{n} 個つぶした",
  crunch_done: "揚げるのに 3 分。つぶすのに {t} 秒。",
  crunch_eat: "においもおいしそう。でもにぎにぎです。食べられません。",
  crunch_paper: "油取り紙、そろそろ替えどき。",
  crunch_pretty: "きれいに揚がりすぎて、つぶせない？",
  crunch_next: "もう一個",
}

export default { en, 'zh-CN': zhCN, es, fr, ja }
