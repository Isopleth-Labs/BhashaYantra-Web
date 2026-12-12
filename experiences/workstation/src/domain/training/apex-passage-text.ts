export type ApexPassageTopic = "general" | "science" | "history" | "geography" | "polity"
  | "office" | "computers" | "education" | "economics" | "everyday";

export interface ApexPassageTextEntry {
  readonly id: string;
  readonly topic: ApexPassageTopic;
  readonly use: "practice" | "transfer";
  readonly difficulty: "foundation" | "standard" | "advanced";
  readonly en: Readonly<{ title: string; text: string }>;
  readonly hi: Readonly<{ title: string; text: string }>;
}

export const apexPassageText: readonly ApexPassageTextEntry[] = [
  {
    id: "general-practice", topic: "general", use: "practice", difficulty: "foundation",
    en: {
      title: "A Library Noticeboard",
      text: "The library noticeboard used to carry a crowded mix of posters, handwritten notes, and old event cards. "
        + "On Monday, the librarian made space for three clear sections. Current events went at the top, regular opening hours stayed in the middle, and book returns had their own strip below. "
        + "Each notice had a date and a contact name. By the end of the week, visitors were finding answers without queuing at the desk.",
    },
    hi: {
      title: "संग्रहालय में दिशा संकेत",
      text: "संग्रहालय में प्रवेश करते ही रमा ने दीवार पर लगा नक्शा देखा। चित्रों वाली दीर्घा बाईं ओर थी और पुराने औजारों का कक्ष ऊपर था। "
        + "उसने पहले नीचे का कक्ष देखने का निश्चय किया, क्योंकि उसके साथ आई दादी सीढ़ियाँ धीरे चढ़ती थीं। "
        + "हर दरवाजे पर कमरे का नाम साफ लिखा था। बाहर आते समय दोनों ने एक सूचना पढ़ी और पूछा कि अगले रविवार को कौन सा कक्ष खुलेगा।",
    },
  },
  {
    id: "general-transfer", topic: "general", use: "transfer", difficulty: "standard",
    en: {
      title: "Reading a Station Timetable",
      text: "At the railway station, a visitor found two trains with similar names on the departure board. "
        + "She checked the train numbers against her ticket and then compared the destination printed in the last column. "
        + "One service stopped at her town, while the other used a different route. A fresh line on the board showed that her platform had changed. "
        + "She read the announcement twice before leading her family to the correct staircase.",
    },
    hi: {
      title: "बाजार की सूचना पट्टिका",
      text: "सोमवार को सब्जी मंडी के बाहर नई सूचना लगी थी। उसमें बताया गया था कि सफाई के कारण कुछ दुकानें अगले दिन दूसरे फाटक के पास लगेंगी। "
        + "सुरेश ने दुकान संख्या पढ़ी और उसे थैले में रखी सूची से मिलाया। "
        + "दूध की दुकान अपने पुराने स्थान पर ही थी, इसलिए उसने वहाँ पहले जाने का विचार किया। "
        + "मंडी से लौटते हुए उसने पड़ोसी को बदले हुए फाटक का रास्ता समझाया।",
    },
  },
  {
    id: "science-practice", topic: "science", use: "practice", difficulty: "standard",
    en: {
      title: "Daily Notes on Seed Growth",
      text: "The science group placed seeds in two shallow trays and labelled them before adding water. "
        + "Every morning, one student photographed the trays and another recorded visible changes. They measured the shoots from the same point and kept the trays beside the same window. "
        + "On the fifth day, a label came loose. The group marked that day's observation as uncertain so the final chart would show what they had actually observed.",
    },
    hi: {
      title: "छाया का बदलता आकार",
      text: "विज्ञान की कक्षा ने मैदान में एक डंडी खड़ी की। रीना ने सुबह उसकी छाया के सिरे पर चाक से निशान लगाया। "
        + "दोपहर में समूह ने फिर उसी डंडी की छाया देखी और दूसरा निशान बनाया। बच्चों ने हर बार समय लिखा, ताकि दोनों मापों की तुलना कर सकें। "
        + "एक निशान पर किसी का पैर पड़ गया था। उसे देखकर शिक्षक ने कहा कि अगले दिन पूरा अवलोकन फिर से दर्ज किया जाए।",
    },
  },
  {
    id: "science-transfer", topic: "science", use: "transfer", difficulty: "standard",
    en: {
      title: "Testing Paper Bridges",
      text: "Two teams built paper bridges between the same pair of wooden blocks. They used sheets of equal size and placed identical coins at the centre, one at a time. "
        + "The record showed how many coins each bridge held before it bent enough to touch the table. "
        + "After three trials, the teams compared the range of results and discussed how a small difference in the position of a coin could affect the outcome.",
    },
    hi: {
      title: "पानी की बूँदों का अवलोकन",
      text: "परख के लिए कविता ने एक जैसी दो तश्तरियाँ लीं। उसने दोनों में बराबर पानी डाला और तश्तरियाँ अलग जगहों पर रखीं। "
        + "एक तश्तरी खिड़की के पास थी और दूसरी छाया में। समूह ने आधे घंटे बाद बचा पानी देखा। "
        + "कविता को याद आया कि खिड़की के पास हवा भी चल रही थी। उसने परिणाम लिखते समय धूप और हवा, दोनों का उल्लेख किया और अगली परख में हवा का असर कम रखने की योजना बनाई।",
    },
  },
  {
    id: "history-practice", topic: "history", use: "practice", difficulty: "standard",
    en: {
      title: "Reading an Old Street Register",
      text: "In the archive, a student compared an old street register with a later directory. Several building numbers had changed. "
        + "She followed the order of shops along the street and matched descriptions of the corner buildings. An entry marked as a grain store in the older register appeared as a workshop in the later book. "
        + "Her notes kept the dates beside each entry and left a blank where the evidence did not settle a match.",
    },
    hi: {
      title: "पुराने पत्रों की सूची",
      text: "परिवार के संदूक में कई पुराने पत्र मिले। नीलम ने पहले लिफाफों पर लिखी तारीख देखी और फिर पत्र लिखने वाले का नाम दर्ज किया। "
        + "कुछ लिफाफे खाली थे, जबकि कई पत्र बिना लिफाफे के रखे थे। "
        + "उसने जिन पत्रों का वर्ष साफ पढ़ा जा सकता था उन्हें क्रम से रखा। "
        + "बाकी पत्रों के आगे प्रश्न चिह्न लगाया। सूची तैयार होने पर दादा ने दो नाम पहचाने और उनके बारे में अपनी यादें सुनाईं।",
    },
  },
  {
    id: "history-transfer", topic: "history", use: "transfer", difficulty: "advanced",
    en: {
      title: "Voices from the Workshop",
      text: "A local history project recorded interviews with workers who remembered the old repair workshop. "
        + "One person recalled a bell at the start of the day, while another remembered taking instructions directly from the supervisor. "
        + "The students listed both accounts with the year each person had worked there. "
        + "They checked these memories against a dated photograph and a wage book. Their exhibit gave readers enough information to decide where the accounts agreed.",
    },
    hi: {
      title: "मिट्टी के बर्तनों का लेखा",
      text: "स्थानीय इतिहास की प्रदर्शनी में मिट्टी के बर्तनों के पास एक छोटी सूची लगाई गई। उसमें प्रत्येक बर्तन का आकार, मिलने की जगह और संग्रह में आने का वर्ष लिखा था। "
        + "दो घड़ों पर एक जैसा निशान दिखा। सीमा ने उन्हें एक ही कारीगर का काम मानने से पहले संग्रह की पुरानी रसीदें देखीं। "
        + "रसीदों में दोनों घड़े अलग गाँवों से आए बताए गए थे। प्रदर्शनी में उसने इस अंतर का भी उल्लेख किया।",
    },
  },
  {
    id: "geography-practice", topic: "geography", use: "practice", difficulty: "foundation",
    en: {
      title: "A Map of the School Route",
      text: "A group of pupils drew a map from the bus stop to the school gate. They first marked landmarks that were easy to see, including a crossing, a large tree, and the post office. "
        + "They added an arrow for north and discussed which turns a new pupil might miss. "
        + "On the second walk, the pupils checked the order and moved one symbol. The revised map was easier to follow from either end of the road.",
    },
    hi: {
      title: "नदी किनारे का मानचित्र",
      text: "सैर से पहले दल ने नदी किनारे का मानचित्र फैलाया। उस पर पुल, उतरने की सीढ़ियाँ और पेड़ों वाला रास्ता अलग रंगों में दिखाए गए थे। "
        + "अर्जुन ने नदी की दिशा पहचानकर मानचित्र को उसी ओर घुमाया। उसे पता चला कि विश्राम स्थल सामने के मोड़ के पार है। "
        + "दल के एक सदस्य ने पैदल जाने वाला रास्ता रेखा से दिखाया। सबने तय किया कि लौटते समय वे उसी पुल का उपयोग करेंगे।",
    },
  },
  {
    id: "geography-transfer", topic: "geography", use: "transfer", difficulty: "standard",
    en: {
      title: "A Map for a Hilly Path",
      text: "The walking group compared two paths on a map of the hills. The shorter path rose quickly from the road and crossed an open slope. "
        + "The longer path stayed lower before returning to the ridge through a sheltered area. "
        + "The group traced both routes, checked where they joined, and marked a clear turning point. Their notes recorded distance and changes in height so that the map would be useful to walkers with different needs.",
    },
    hi: {
      title: "बारिश के बाद गली की जाँच",
      text: "बारिश थमने पर बच्चों ने अपनी गली का छोटा मानचित्र बनाया। उन्होंने देखा कि पानी मुख्य सड़क से नीचे की ओर बह रहा था। "
        + "एक दुकान के पास नाली ढकी थी और उससे आगे पानी जमा था। मानचित्र में बच्चों ने ढलान की दिशा तीर से दिखाई और नाली के पास अलग निशान लगाया। "
        + "अगले दिन धूप निकलने पर उन्होंने उसी जगह को फिर देखा और पहले वाले मानचित्र पर नई स्थिति दर्ज की।",
    },
  },
  {
    id: "polity-practice", topic: "polity", use: "practice", difficulty: "standard",
    en: {
      title: "An Agenda for the Ward Meeting",
      text: "Before an open ward meeting, a volunteer read the agenda on the noticeboard. Street lighting, the library schedule, and a clogged drain were listed as separate items. "
        + "She prepared a short account of where the drain blocked and took a dated photograph along. "
        + "After the discussion, she checked the written minutes for the agreed follow-up. The note distinguished each suggestion made during the meeting from the actions assigned for the coming week.",
    },
    hi: {
      title: "मोहल्ले की बैठक का प्रस्ताव",
      text: "मोहल्ले की बैठक में सड़क की बत्ती और खेल के मैदान पर चर्चा होने वाली थी। अमन ने विषयों की सूची पहले ही पढ़ ली। "
        + "वह उस खंभे का क्रमांक लिखकर लाया जिसकी बत्ती कई दिनों से बंद थी। बैठक में लोगों ने दोनों विषयों पर बारी से बात की। "
        + "अंत में लिखी गई कार्यवाही में एक जिम्मेदार व्यक्ति और अगली जाँच की तारीख दर्ज थी। अमन ने उस तारीख को अपनी डायरी में लिख लिया।",
    },
  },
  {
    id: "polity-transfer", topic: "polity", use: "transfer", difficulty: "advanced",
    en: {
      title: "Reading a Public Consultation Note",
      text: "The residents of a town were invited to comment on a draft plan for a public reading room. "
        + "A teacher read the proposal and marked the paragraphs dealing with evening access and space for wheelchairs. "
        + "Her written submission explained the changes she wanted and gave examples from the existing library. "
        + "When the revised plan appeared, she compared the two versions and recorded which suggestions had been accepted and which subjects still needed discussion.",
    },
    hi: {
      title: "ग्राम सभा की कार्यवाही पढ़ना",
      text: "ग्राम सभा के बाद मीरा ने सार्वजनिक सूचना पटल पर लिखी कार्यवाही पढ़ी। बैठक में तालाब की सफाई और बस अड्डे पर छाया की जरूरत उठाई गई थी। "
        + "पहले विषय पर किए जाने वाले काम और उसकी जाँच का समय दर्ज था। दूसरे विषय के सामने और जानकारी जुटाने की बात लिखी थी। "
        + "मीरा ने दोनों बातें अलग-अलग लिखीं और अगली बैठक के लिए बस अड्डे से जुड़े अपने सुझाव तैयार किए।",
    },
  },
  {
    id: "office-practice", topic: "office", use: "practice", difficulty: "foundation",
    en: {
      title: "Registering Incoming Letters",
      text: "The office received several letters shortly before noon. The clerk entered each date and sender in the register, then wrote a brief subject that could be understood without rereading the letter. "
        + "A letter about a delivery was attached to the copy of an earlier request. "
        + "Before sending the letters to the relevant desks, the clerk compared their receipt numbers with the register and corrected one entry that had been copied twice.",
    },
    hi: {
      title: "फाइल लौटाने की रसीद",
      text: "कार्य पूरा होने पर पूजा ने फाइल अभिलेख कक्ष में लौटाई। कर्मचारी ने फाइल का क्रमांक रसीद से मिलाया और वापसी की तारीख लिखी। "
        + "एक संलग्न पत्र अलग रखा था, इसलिए पूजा ने उसे सही पन्ने के साथ जोड़ दिया। फिर दोनों ने पन्नों की गिनती देखी। "
        + "अभिलेख कक्ष में फाइल अपनी अलमारी में रख दी गई और पूजा को हस्ताक्षर वाली रसीद मिली। उसने रसीद अपने काम के रजिस्टर में रख ली।",
    },
  },
  {
    id: "office-transfer", topic: "office", use: "transfer", difficulty: "advanced",
    en: {
      title: "Reconciling a Stock Register",
      text: "During a stationery count, the officer found that the register showed more notebooks than the cupboard held. "
        + "She compared the signed issue slips with the most recent entries and noticed that one bundle had already been transferred to a training room. "
        + "The cupboard count was correct. She added the missing transfer entry with its original date and slip number, then asked a colleague to verify the revised balance before the record was closed.",
    },
    hi: {
      title: "बैठक के बाद काम की सूची",
      text: "साप्ताहिक बैठक के बाद सचिव ने कार्यवाही से जरूरी कामों की सूची बनाई। हर पंक्ति में काम का विवरण, जिम्मेदार कर्मचारी और पूरा करने की तारीख रखी गई। "
        + "दो कामों के लिए दूसरे विभाग का उत्तर चाहिए था, इसलिए उनकी स्थिति अलग लिखी गई। "
        + "सूची भेजने से पहले सचिव ने तय समय को बैठक में लिखे मसौदे से मिलाया। अगले सप्ताह कर्मचारियों ने इसी सूची के आधार पर अपनी प्रगति की जानकारी दी।",
    },
  },
  {
    id: "computers-practice", topic: "computers", use: "practice", difficulty: "foundation",
    en: {
      title: "Naming Files in a Shared Folder",
      text: "Three people were editing different documents in a shared folder. They agreed to put the date and a short subject in each file name. "
        + "A draft waiting for review kept the word draft in its name. The person approving a document moved its final copy into a separate folder. "
        + "At the next meeting, someone asked for a letter from the previous week and found the approved version by searching for its subject.",
    },
    hi: {
      title: "साझा कंप्यूटर पर दस्तावेज",
      text: "प्रशिक्षण कक्ष में कई लोग एक ही कंप्यूटर पर काम करते थे। विभा ने अपना दस्तावेज तय किए गए फोल्डर में रखा और नाम में विषय तथा तारीख जोड़ी। "
        + "उसने अगले दिन की कक्षा के लिए एक प्रति भी बनाई। बाद में सहपाठी को वही दस्तावेज चाहिए था। "
        + "विभा ने उसे फोल्डर का नाम बताया और दोनों ने प्रति खोलकर अंतिम पन्ना देखा। संशोधित पन्ना सही था, इसलिए उन्होंने उसी प्रति का उपयोग किया।",
    },
  },
  {
    id: "computers-transfer", topic: "computers", use: "transfer", difficulty: "standard",
    en: {
      title: "Tracing a Table Error",
      text: "A team noticed that the total in its spreadsheet had changed after a new row was added. "
        + "They opened a working copy and compared the formula with the rows it was expected to include. The last entry fell outside that range. "
        + "After adjusting the range, they checked the result with a separate calculation and wrote a brief note explaining the edit. The team kept the original file as a record of the check.",
    },
    hi: {
      title: "ईमेल में सही संलग्नक",
      text: "प्रशिक्षक को ईमेल भेजने से पहले अली ने संलग्नक का नाम देखा। नाम सही लग रहा था, लेकिन फाइल खोलने पर पता चला कि यह पिछले सप्ताह का मसौदा है। "
        + "उसने नया दस्तावेज चुना और पहली तथा अंतिम पंक्ति को अपनी सूची से मिलाया। "
        + "फिर उसने संलग्नक और ईमेल का विषय एक बार साथ पढ़े। जाँच पूरी होने पर उसने संदेश भेजा और भेजी गई प्रति अपने खाते में देखकर पुष्टि की।",
    },
  },
  {
    id: "education-practice", topic: "education", use: "practice", difficulty: "foundation",
    en: {
      title: "Reading Together",
      text: "The teacher asked pupils to read a short story in pairs. One pupil read the first paragraph aloud, and the other pointed to a phrase that helped explain the setting. "
        + "They exchanged roles for the next paragraph. Afterwards, each pupil wrote a short question about the story and handed it to their partner. "
        + "The class used the questions to discuss details they had noticed and to revisit a passage that many pupils found difficult.",
    },
    hi: {
      title: "गणित की जोड़ी में अभ्यास",
      text: "गणित के समय शिक्षक ने बच्चों को जोड़ियों में बाँटकर एक सवाल दिया। आरती ने पहली गणना कागज पर लिखी और समीर ने उसे धीरे से पढ़कर जाँचा। "
        + "दूसरे सवाल में दोनों ने भूमिकाएँ बदल लीं। जब उनके उत्तर अलग आए, उन्होंने एक दूसरे को अपना तरीका बताया। "
        + "अंत में आरती ने वह कदम घेर दिया जहाँ पहली बार चूक हुई थी। अगले सवाल में उसने उसी कदम पर विशेष ध्यान दिया।",
    },
  },
  {
    id: "education-transfer", topic: "education", use: "transfer", difficulty: "standard",
    en: {
      title: "Reviewing a Class Project",
      text: "When the class presented its projects, each group brought a neat display and a short record of its work. The pupils described one difficulty they had faced and explained how they dealt with it. "
        + "Their teacher asked the listeners to note a point they understood well and one question they still had. "
        + "After the presentations, each group reviewed these notes and chose a change it could make before showing its project to another class.",
    },
    hi: {
      title: "अगले पाठ की तैयारी",
      text: "अगले पाठ के लिए नंदिता ने अपनी पिछली कक्षा की कॉपी खोली। उसने उदाहरण ढके और खाली पन्ने पर नियम अपने शब्दों में लिखा। "
        + "फिर उसने कॉपी से मिलाकर देखा कि किस हिस्से में उसे संदेह था। "
        + "वह उस हिस्से पर एक छोटा प्रश्न लिखकर कक्षा में ले गई। पाठ के बाद शिक्षक ने एक नया उदाहरण दिया। नंदिता ने अपना उत्तर जाँचा और उसमें सही कदमों के आगे निशान लगाया।",
    },
  },
  {
    id: "economics-practice", topic: "economics", use: "practice", difficulty: "standard",
    en: {
      title: "Comparing Unit Prices",
      text: "At a grocery stall, a shopper compared two bags of rice. One cost 120 rupees for 3 kilograms, and the other cost 90 rupees for 2 kilograms. "
        + "She worked out the price per kilogram and wrote the figures beside each bag. The larger bag cost less per kilogram. "
        + "She considered how much rice her household would use before deciding, since the lower unit price came with a higher payment at the counter.",
    },
    hi: {
      title: "साप्ताहिक खर्च की सूची",
      text: "रविवार शाम गणेश ने सप्ताह भर की रसीदें मेज पर रखीं। उसने भोजन, यात्रा और घर के छोटे सामान के खर्च अलग लिखे। "
        + "यात्रा की एक रसीद उसकी सूची में पहले से दर्ज थी, इसलिए उसने उस रकम को दोबारा नहीं जोड़ा। "
        + "फिर तीनों हिस्सों का योग निकालकर पूरे सप्ताह की राशि की जाँच की। महीने के आखिर में वह देखना चाहता था कि अलग-अलग हफ्तों में खर्च कैसे बदला।",
    },
  },
  {
    id: "economics-transfer", topic: "economics", use: "transfer", difficulty: "advanced",
    en: {
      title: "Tracking Orders at a Small Shop",
      text: "A small shop received more lunch orders than usual on Friday. The owner listed the orders already paid for and kept pending orders in a separate column. "
        + "She recorded the cost of ingredients and packaging for the orders completed that day. "
        + "When she reviewed the figures, the higher sales looked encouraging, but a costly delivery had reduced the difference between sales and costs. The record helped her explain the result to her business partner.",
    },
    hi: {
      title: "मेले की दुकान का हिसाब",
      text: "मेले की दुकान पर बच्चों ने अपने बनाए कार्ड बेचे। दिन भर में मिली रकम को उन्होंने एक तरफ लिखा और कागज, रंग तथा मेज के किराए को दूसरी तरफ रखा। "
        + "कुछ कार्ड बचे थे, इसलिए उनकी संख्या भी दर्ज की गई। "
        + "शाम को हिसाब देखने पर बच्चों ने बिक्री और खर्च की तुलना की। उन्हें समझ में आया कि मेज पर रखी नकद राशि से दिन की कमाई का पूरा पता नहीं चलता।",
    },
  },
  {
    id: "everyday-practice", topic: "everyday", use: "practice", difficulty: "foundation",
    en: {
      title: "Planning a Shared Meal",
      text: "A family planned lunch for relatives who were visiting on Sunday. They checked which ingredients were already in the kitchen and drew up a short list for the market. "
        + "Someone offered to bring fruit, so that item came off the list. The family chose a time for lunch that suited the guests arriving by bus. "
        + "Before leaving for the market, they read the revised list together and made sure each task had been assigned.",
    },
    hi: {
      title: "सुबह की तैयारी",
      text: "सुबह की जल्दी से बचने के लिए जानकी ने रात में अपना थैला तैयार किया। उसने किताबें, पानी की बोतल और घर की चाबी अपनी जगह रखी। "
        + "दरवाजे के पास एक छोटी पर्ची रखी, जिस पर दूध लाने की बात लिखी थी। "
        + "सुबह निकलते समय उसने आसमान देखा और छाता भी ले लिया। बस पकड़ने के बाद उसने पर्ची फिर पढ़ी और लौटने के रास्ते में दुकान पर रुकने का समय तय किया।",
    },
  },
  {
    id: "everyday-transfer", topic: "everyday", use: "transfer", difficulty: "standard",
    en: {
      title: "Returning a Borrowed Tool",
      text: "Dev borrowed a small toolkit to repair a loose cupboard handle. He kept the screws in a tray while he worked and returned each tool to its place as soon as he was done. "
        + "The next evening, he found the owner away and left a message asking when to drop it off. "
        + "They arranged to meet by the gate. Dev checked that the box was complete and thanked his neighbour when he handed it back.",
    },
    hi: {
      title: "मेहमान के लिए रास्ता",
      text: "मेहमान की बस का समय पता चलने पर सना ने घर तक पहुँचने का रास्ता लिखकर भेजा। उसने पहले फाटक का रंग बताया और फिर सड़क के उस मोड़ का उल्लेख किया जहाँ दवा की दुकान थी। "
        + "छोटी गली के शुरू में घर की संख्या दिखाई नहीं देती थी। सना ने वहाँ लगे पेड़ को पहचान के लिए लिखा। "
        + "बस पहुँचते ही मेहमान ने संदेश पढ़ा और सही मोड़ लेकर घर तक आ गया।",
    },
  },
];
