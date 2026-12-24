// What the groups on campus talk about. `open` is what you hear as you walk up;
// each turn may add a few lines (`say`), then offers your replies, each as
// [what you say, ...[speaker, what they answer]]. Speakers are member numbers.
export const TOPICS = [
  { open: [[0, 'Grabe, may long quiz daw bukas sa Math.'], [1, 'Ha?! Akala ko next week pa.'], [2, 'Chapter 4 lang daw, pero mahaba.']],
    idle: [[1, 'Sino may notes? Pahiram naman.']],
    turns: [
      { say: [[1, 'Uy, ikaw, nag-review ka na ba?']], you: [
        ['Konti pa lang. Sabay tayo mag-review?', [0, 'Game! Sa library after class.'], [2, 'Sama ako, magdadala ako ng snacks.']],
        ['Hindi pa. Bahala na si Batman.', [1, 'Haha! Same energy.'], [0, 'Kayong dalawa talaga.']],
        ['Tapos na. Madali lang.', [2, 'Wow, sana all!'], [1, 'Turuan mo naman kami.']]] },
      { say: [[0, 'Ano ba pinaka-mahirap para sa inyo?']], you: [
        ['Yung word problems.', [2, 'Oo! Lalo na yung may dalawang tren.'], [0, 'Practice lang yan. May reviewer ako.']],
        ['Factoring, lagi akong nalilito.', [0, 'Isulat mo muna lahat ng factors, gagaan yan.'], [1, 'Ayun pala yung trick.']],
        ['Yung gumising nang maaga.', [1, 'Haha, totoo yan.'], [2, 'First period pa naman.']]] },
      { say: [[2, 'O sige, goodluck sa ating lahat bukas!']], you: [['Goodluck! Kaya natin to.', [0, 'Apir!']], ['Libre ko kayo pag pumasa.', [1, 'Narinig niyo yun ha, walang bawian!']]] },
    ] },
  { open: [[0, 'Nakita mo ba yung laro kahapon?'], [1, 'Oo! Buzzer beater sa dulo!'], [2, 'Sumigaw yung buong gym.']],
    idle: [[0, 'Intrams na next month.']],
    turns: [
      { say: [[0, 'Naglalaro ka ba ng basketball?']], you: [
        ['Oo, point guard ako.', [1, 'Uy, kulang kami ng guard! Sali ka.'], [0, 'Practice tuwing Friday sa court.']],
        ['Mas volleyball ako.', [2, 'Ako rin! Tryouts sa Miyerkules.'], [1, 'Sige, manonood kami.']],
        ['Taga-cheer lang ako.', [0, 'Kailangan din yan!'], [2, 'Ikaw na magdala ng drum.']]] },
      { say: [[1, 'Sino kaya mananalo sa intrams?']], you: [
        ['Tayo, syempre!', [0, 'Yan ang gusto kong marinig!']],
        ['Yung seniors, malalaki sila.', [2, 'Malaki nga, pero mabagal.'], [1, 'Haha, wag mong iparinig.']]] },
      { say: [[0, 'Kita-kita sa court mamaya ha.']], you: [['Game, pupunta ako.', [1, 'Ayos! Dalhin mo sapatos mo.']], ['Titingnan ko, may gagawin pa ako.', [2, 'Sige, habol ka na lang.']]] },
    ] },
  { open: [[0, 'Gutom na ako. Ano ulam sa canteen?'], [1, 'Chicken adobo daw ngayon.'], [2, 'Naubos na yata yung turon.']],
    idle: [[1, 'Ang haba ng pila kanina.']],
    turns: [
      { say: [[0, 'Ikaw, ano usual mo?']], you: [
        ['Pancit canton, classic.', [2, 'Extra calamansi dapat.'], [0, 'Tama!']],
        ['Siomai rice.', [1, 'With chili garlic?'], [2, 'Ayan, nagutom tuloy ako lalo.']],
        ['May baon ako.', [0, 'Uy, patikim!'], [1, 'Ayan na si buraot.']]] },
      { say: [[2, 'Pinakamasarap na merienda, go.']], you: [
        ['Turon na may langka.', [2, 'THANK you. Sa wakas may nakaintindi.']],
        ['Fishball sa labas ng gate.', [0, 'Sweet and spicy sauce!'], [1, 'Sabay tayo mamaya.']],
        ['Halo-halo, kahit umuulan.', [1, 'Kakaiba ka, pero sige.']]] },
      { say: [[0, 'Tara, pila na tayo bago mag-bell.']], you: [['Tara!', [1, 'Unahan na!']], ['Kayo na lang, busog pa ako.', [2, 'Sige, ipagtatabi ka namin ng turon.']]] },
    ] },
  { open: [[0, 'May project tayo sa Science, di ba?'], [1, 'Oo, volcano daw, o kahit anong experiment.'], [2, 'Ayoko na ng volcano, lagi na lang.']],
    idle: [[2, 'Kailan ba deadline nun?']],
    turns: [
      { say: [[1, 'May idea ka ba?']], you: [
        ['Magtanim tayo ng monggo sa iba’t ibang ilaw.', [2, 'Simple pero maganda!'], [0, 'Ako na magdidilig.']],
        ['Water filter gamit buhangin at uling.', [1, 'Uy, useful yan pag bumabaha.'], [2, 'Sige, yan na!']],
        ['Volcano pa rin.', [2, 'Haha, ikaw bahala sa suka.']]] },
      { say: [[0, 'Sino magpe-present?']], you: [
        ['Ako na, sanay ako.', [1, 'Hero!'], [2, 'Ako na sa poster.']],
        ['Kahit sino, wag lang ako.', [0, 'Jack en poy tayo mamaya.']]] },
    ] },
  { open: [[0, 'Narinig niyo? May foundation day next week.'], [1, 'May booths daw, at may banda.'], [2, 'Gusto ko mag-booth ng milk tea.']],
    idle: [[0, 'Walang klase nun, di ba?']],
    turns: [
      { say: [[2, 'Sasali ka ba sa booth namin?']], you: [
        ['Sige, ako sa cashier.', [2, 'Perfect! Wag kang magkakamali sa sukli.']],
        ['Ako taga-tawag ng customers.', [1, 'Bagay sayo yan, malakas boses.'], [0, 'Haha!']],
        ['Bibili na lang ako.', [2, 'Dalawang cup ha, bilang suporta.']]] },
      { say: [[1, 'Anong kanta gusto niyong tugtugin ng banda?']], you: [
        ['OPM, syempre.', [0, 'Sing-along tayo!']],
        ['Kahit ano, basta malakas.', [1, 'Rakrakan na!']]] },
    ] },
  { size: 2, open: [[0, 'Ang init ngayon, grabe.'], [1, 'Tapos mamaya uulan naman.']],
    idle: [[0, 'May payong ka ba?']],
    turns: [
      { say: [[0, 'Ikaw, team araw o team ulan?']], you: [
        ['Team ulan, masarap matulog.', [1, 'Sabi ko na eh.'], [0, 'Pero baha naman.']],
        ['Team araw, para makalaro.', [0, 'Apir!']]] },
      { say: [[1, 'Sana suspended kung bumagyo.']], you: [['Wag naman, ingat tayong lahat.', [1, 'Oo nga, stay safe.']], ['Mag-review ka pa rin, ha.', [0, 'Haha, teacher ka ba?']]] },
    ] },
  { teacher: true, size: 3, open: [[0, 'O, kumusta ang mga assignment niyo?'], [1, 'Tapos na po, Ma’am... Sir.'], [2, 'Halos tapos na po.']],
    idle: [[0, 'Huwag kalimutang uminom ng tubig.']],
    turns: [
      { say: [[0, 'At ikaw, anong paborito mong subject?']], you: [
        ['Science po.', [0, 'Magaling! Sali ka sa science club.']],
        ['P.E. po!', [0, 'Haha, mabuti nang malusog.'], [1, 'Ako rin po!']],
        ['Recess po.', [0, 'Hmm. Masarap nga naman, pero mag-aral ha.'], [2, 'Nahuli ka!']]] },
      { say: [[0, 'O siya, mag-ingat kayo at mag-aral nang mabuti.']], you: [['Opo, salamat po!', [0, 'Walang anuman.']]] },
    ] },
];
