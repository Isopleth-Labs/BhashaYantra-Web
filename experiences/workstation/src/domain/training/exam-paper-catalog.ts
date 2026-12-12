import { typingSourceToUnicode, unicodeToTypingSource } from "@/domain/typing/typing-engine";
import type { ReadyTypingLayoutId, TypingLanguageCode } from "@/domain/typing/typing-profiles";
import { searchPassages, type PassageSearchEntry } from "./passage-search";

export type ExamPaperLength = "short" | "full";
export type ExamPaperDifficulty = "foundation" | "standard" | "advanced";
export type ExamPaperTopic = "administration" | "railways" | "courts" | "education"
  | "public-health" | "environment" | "finance" | "digital-services";

/** Paper provenance is independent of the evidence for an examination rule. */
export interface ExamPaper {
  readonly id: string;
  readonly contentRevision: "2026-10-11.v1";
  readonly profileId: string;
  readonly title: string;
  readonly topic: ExamPaperTopic;
  readonly topicLabel: string;
  readonly language: TypingLanguageCode;
  readonly length: ExamPaperLength;
  readonly difficulty: ExamPaperDifficulty;
  readonly text: string;
  readonly wordCount: number;
  /** Unicode code points, not physical key depressions or Hindi graphemes. */
  readonly unicodeCodePointCount: number;
  readonly averageWordLength: number;
  readonly compatibleLayoutIds: readonly ReadyTypingLayoutId[];
  readonly referenceCycle: string;
  readonly cycleKind: "untied-practice" | "historical-reference-practice" | "unverified-pattern-practice";
  readonly provenance: {
    readonly kind: "original-practice";
    readonly author: "BhashaYantra";
    readonly authoredOn: "2026-10-11";
    readonly sourceTopicIds: readonly ExamPaperTopic[];
    readonly note: string;
  };
}

export interface ExamPaperFilters {
  readonly query?: string;
  readonly topic?: ExamPaperTopic;
  readonly length?: ExamPaperLength;
  readonly difficulty?: ExamPaperDifficulty;
  readonly layoutId?: ReadyTypingLayoutId;
}

export interface ExamPaperSource {
  readonly paperId: string;
  readonly keys: string;
  readonly target: string;
  readonly wordCount: number;
  /** Source code points; this is not an official physical-key count. */
  readonly characterCount: number;
  readonly conversionWarnings: number;
  readonly roundTripExact: boolean;
  readonly punctuationAdjusted: boolean;
}

interface TopicEssay {
  readonly id: ExamPaperTopic;
  readonly label: string;
  readonly difficulty: ExamPaperDifficulty;
  readonly english: readonly string[];
  readonly hindi: readonly string[];
}

// Independently authored fiction about administrative work. These are not
// scraped material, quotations, current-affairs reporting or official papers.
const TOPICS: readonly TopicEssay[] = [
  {
    id: "administration", label: "Records and public service", difficulty: "foundation",
    english: [
      "At the beginning of the working day, the receiving assistant arranged the applications in the order in which they had arrived. A small register recorded the date, subject and department for each request. The assistant checked the enclosure list before giving a receipt. Missing information was explained in plain language so that a citizen could complete the request without another unnecessary journey.",
      "The reviewing officer separated decisions from supporting evidence. A recommendation was entered only after the relevant record had been read. If two documents contained different spellings of a name, the file was returned for clarification rather than changed from memory. Every correction carried a short reason and the initials of the employee who made it. This preserved a clear route from the original application to the final decision.",
      "At the end of the week, the section prepared a brief summary of pending work. It described the oldest requests, the reason for delay and the next action assigned to each team. The summary did not include personal details that were unnecessary for planning. Staff used it to distribute work fairly and to explain progress at the next review meeting.",
    ],
    hindi: [
      "कार्यालय खुलने पर प्राप्ति सहायक ने आवेदन आने के क्रम में रखे। छोटी पंजी में तारीख विषय और संबंधित विभाग का विवरण दर्ज किया गया। सहायक ने रसीद देने से पहले संलग्न पत्रों की सूची जांची। अधूरी सूचना के बारे में नागरिक को सरल भाषा में बताया गया ताकि वह अनावश्यक यात्रा किए बिना अपना अनुरोध पूरा कर सके।",
      "जांच अधिकारी ने निर्णय और उसके आधार को अलग रखा। संबंधित अभिलेख पढ़ने के बाद ही सिफारिश दर्ज की गई। नाम की वर्तनी अलग मिलने पर स्मृति से सुधार करने के स्थान पर स्पष्टीकरण मांगा गया। प्रत्येक बदलाव के साथ कारण और कर्मचारी का नाम लिखा गया। इससे आवेदन से अंतिम निर्णय तक की प्रक्रिया स्पष्ट बनी रही।",
      "सप्ताह के अंत में लंबित काम का संक्षिप्त विवरण तैयार हुआ। इसमें पुराने अनुरोध देरी का कारण और अगला कार्य बताया गया। योजना के लिए अनावश्यक निजी जानकारी शामिल नहीं की गई। इस विवरण से कार्य का उचित वितरण हुआ और अगली समीक्षा बैठक में प्रगति समझाना आसान बना।",
    ],
  },
  {
    id: "railways", label: "Railway coordination", difficulty: "standard",
    english: [
      "A station team reviewed the day's service plan before the first departure. The controller compared platform assignments with maintenance information and the available staff. A change was announced only after the station office confirmed it. Clear communication helped passengers distinguish a revised departure time from a temporary platform change. The record identified the person responsible for each update.",
      "During a routine inspection, a worker reported that a sign near the waiting area was difficult to read. The supervisor entered the location, the condition and the proposed action in the maintenance register. The matter did not require a dramatic announcement, but it still required a documented response. Small improvements to signs, lighting and accessible paths can prevent confusion during busy periods.",
      "The evening report compared the planned work with the work actually completed. Unfinished tasks were carried forward with an explanation and a named contact. Freight records, passenger notices and safety observations were kept in their proper sections. Before transmission, another employee checked place names and time entries. Accurate records supported coordination between teams that did not work the same shift.",
    ],
    hindi: [
      "पहली गाड़ी रवाना होने से पहले स्टेशन दल ने सेवा योजना की समीक्षा की। नियंत्रण कर्मचारी ने मंच आवंटन का मिलान रखरखाव सूचना और उपलब्ध कर्मचारियों से किया। बदलाव की घोषणा स्टेशन कार्यालय की पुष्टि के बाद हुई। स्पष्ट संदेश से यात्री प्रस्थान समय और मंच परिवर्तन का अंतर समझ सके। प्रत्येक सूचना के लिए जिम्मेदार व्यक्ति का विवरण सुरक्षित रखा गया।",
      "नियमित निरीक्षण में कर्मचारी ने बताया कि प्रतीक्षा क्षेत्र का संकेत ठीक से पढ़ा नहीं जा रहा था। पर्यवेक्षक ने स्थान स्थिति और आवश्यक कार्य रखरखाव पंजी में दर्ज किया। यह छोटी समस्या थी फिर भी लिखित कार्यवाही जरूरी थी। संकेत प्रकाश और सुगम रास्ते में छोटे सुधार व्यस्त समय की उलझन कम कर सकते हैं।",
      "शाम की रिपोर्ट में नियोजित और पूरे हुए काम का मिलान किया गया। अधूरे काम के साथ कारण और संपर्क व्यक्ति का नाम लिखा गया। यात्री सूचना माल अभिलेख और सुरक्षा निरीक्षण अलग अनुभाग में रखे गए। भेजने से पहले दूसरे कर्मचारी ने स्थान और समय की जांच की। इससे अलग पाली के दलों के बीच समन्वय बना रहा।",
    ],
  },
  {
    id: "courts", label: "Court registry and correspondence", difficulty: "advanced",
    english: [
      "The registry received a bundle of documents for a scheduled hearing. The clerk compared its enclosure list with the pages supplied and noted a missing annexure. A written acknowledgement described what had been received without expressing an opinion on the dispute. The file was placed in the assigned section, where access remained limited to employees authorised to handle the record.",
      "A draft notice was checked for the case reference, the names of the parties and the scheduled place of appearance. The assistant read the final copy against the approved draft instead of relying on a previous notice. Similar names were not treated as interchangeable. Any uncertainty was referred to the supervising officer before the document was issued.",
      "When a copy was requested, the copying section verified the request and recorded the pages released. The entry included the date and the responsible employee. Notes used for internal preparation remained separate from the authorised order. Careful typing could not replace legal review, but it helped preserve the meaning of the approved text and prevented avoidable mistakes in routine correspondence.",
    ],
    hindi: [
      "निर्धारित सुनवाई के लिए अभिलेख अनुभाग को दस्तावेज मिले। लिपिक ने संलग्न सूची का मिलान पृष्ठों से किया और एक प्रतिलिपि की कमी लिखी। प्राप्ति सूचना में मिले हुए पत्रों का विवरण था विवाद पर कोई राय नहीं थी। फाइल निर्धारित अनुभाग में रखी गई जहां केवल अधिकृत कर्मचारी को अभिलेख देखने की अनुमति थी।",
      "सूचना के प्रारूप में प्रकरण संख्या पक्षकारों के नाम और उपस्थित होने का स्थान जांचा गया। सहायक ने अंतिम प्रति का मिलान स्वीकृत प्रारूप से किया। उसने पिछली सूचना पर भरोसा नहीं किया। मिलते हुए नामों को एक समान नहीं माना गया। दस्तावेज जारी करने से पहले अस्पष्ट विवरण पर्यवेक्षक के सामने रखा गया।",
      "प्रतिलिपि मांगने पर संबंधित अनुभाग ने अनुरोध जांचकर जारी पृष्ठों का विवरण दर्ज किया। प्रविष्टि में तारीख और जिम्मेदार कर्मचारी का नाम था। आंतरिक तैयारी के नोट अधिकृत आदेश से अलग रहे। सावधानी से की गई टाइपिंग कानूनी समीक्षा का विकल्प नहीं थी लेकिन इससे स्वीकृत पाठ का अर्थ और पत्र व्यवहार की स्पष्टता सुरक्षित रही।",
    ],
  },
  {
    id: "education", label: "Education and libraries", difficulty: "foundation",
    english: [
      "The school office prepared a reading programme with help from teachers and the local library. Each class selected books appropriate to its reading level. Students could recommend a title and explain why another reader might enjoy it. The programme valued steady participation rather than the number of pages read in a single sitting. Teachers kept brief notes about progress and difficulty.",
      "The library register recorded the borrower, the book reference and the expected return date. A damaged cover was noted when the book was issued so that a later borrower would not be blamed for it. Staff arranged a separate shelf for books awaiting repair. A clear record protected both the collection and the people using it.",
      "Before preparing the term summary, the office checked class totals against the underlying entries. An absent mark was not replaced by a guessed result. Teachers were asked to resolve uncertain records. The final summary explained its reporting period and kept individual student details out of the public notice. Reliable administration gave teachers more time for learning and reduced repeated enquiries from families.",
    ],
    hindi: [
      "विद्यालय कार्यालय ने शिक्षक और स्थानीय पुस्तकालय की सहायता से पठन कार्यक्रम बनाया। प्रत्येक कक्षा ने अपने स्तर के अनुसार पुस्तकें चुनीं। विद्यार्थी पुस्तक सुझाकर बता सकता था कि दूसरे पाठक को वह क्यों अच्छी लगेगी। कार्यक्रम में एक दिन के पृष्ठों से अधिक नियमित भागीदारी का महत्व था। शिक्षक ने प्रगति और कठिनाई के छोटे नोट रखे।",
      "पुस्तकालय पंजी में पाठक पुस्तक संख्या और वापसी की तारीख लिखी गई। पुस्तक देते समय खराब आवरण का विवरण दर्ज हुआ ताकि अगले पाठक पर उसका दोष न आए। मरम्मत की प्रतीक्षा वाली पुस्तकों के लिए अलग स्थान बनाया गया। स्पष्ट अभिलेख से संग्रह और उसका उपयोग करने वाले लोगों की सुरक्षा हुई।",
      "सत्र का सारांश बनाने से पहले मूल प्रविष्टियों से कुल का मिलान किया गया। अनुपस्थित अंक को अनुमान से नहीं भरा गया। शिक्षक से संदिग्ध अभिलेख की जांच कराई गई। अंतिम विवरण में अवधि बताई गई और सार्वजनिक सूचना से निजी जानकारी अलग रही। विश्वसनीय व्यवस्था ने परिवारों की बार बार होने वाली पूछताछ कम की।",
    ],
  },
  {
    id: "public-health", label: "Public health reporting", difficulty: "standard",
    english: [
      "A local health centre reviewed its supply register before preparing a request for materials. The assistant compared the opening balance, the quantity received and the quantity used. An unexpected difference was reported to the responsible officer. The request described the need without including patient names or details that were unrelated to stock planning. A second employee checked the figures before approval.",
      "The outreach team planned visits around the villages listed in its service schedule. The plan included travel arrangements, contact persons and a way to record work that could not be completed. Field staff used consistent headings when sending their reports. A blank field was explained rather than treated as a zero, because missing information and an observed absence were different situations.",
      "At the monthly review, the team discussed delays and opportunities to improve access. Public information was written in clear language and distinguished confirmed observations from estimates. Personal records remained available only for authorised work. Accurate clerical practice did not make a medical decision, but it helped qualified staff use dependable information while planning services for the community.",
    ],
    hindi: [
      "स्थानीय स्वास्थ्य केंद्र ने सामग्री मांगने से पहले भंडार पंजी की जांच की। सहायक ने आरंभिक शेष प्राप्त मात्रा और उपयोग का मिलान किया। अप्रत्याशित अंतर संबंधित अधिकारी को बताया गया। मांग में आवश्यकता का विवरण था रोगी का नाम या असंबंधित निजी जानकारी नहीं थी। स्वीकृति से पहले दूसरे कर्मचारी ने आंकड़े जांचे।",
      "क्षेत्र दल ने सेवा सूची के गांवों के अनुसार भ्रमण योजना बनाई। उसमें यात्रा संपर्क व्यक्ति और अधूरे काम को दर्ज करने की व्यवस्था थी। कर्मचारियों ने रिपोर्ट भेजते समय एक समान शीर्षक रखे। खाली प्रविष्टि का कारण बताया गया उसे शून्य नहीं माना गया। अनुपलब्ध जानकारी और देखी गई अनुपस्थिति अलग स्थितियां थीं।",
      "मासिक बैठक में दल ने देरी और पहुंच बेहतर करने के अवसर पर चर्चा की। सार्वजनिक सूचना सरल भाषा में लिखी गई और अनुमान को पुष्ट निरीक्षण से अलग बताया गया। निजी अभिलेख केवल अधिकृत कार्य के लिए उपलब्ध रहे। सही लिपिकीय काम चिकित्सा निर्णय नहीं था लेकिन उसने योग्य कर्मचारियों को विश्वसनीय सूचना प्रदान की।",
    ],
  },
  {
    id: "environment", label: "Water and environmental records", difficulty: "standard",
    english: [
      "The field team recorded observations from several water points after the seasonal inspection. Each entry identified the location, the collection date and the unit used for a measurement. Results from different locations were not combined into one unexplained figure. A sample that required further examination was marked clearly. The operator retained the original note when preparing the summary.",
      "A community meeting considered the condition of drains, public paths and waste collection points. Residents described places where routine maintenance would make a practical difference. The office prepared a work list with a contact person and an expected review date. A proposed activity was not reported as completed merely because it had been approved.",
      "The follow-up report compared the work list with observations from a second visit. Photographs were labelled with the location rather than used as a substitute for the written record. The team described remaining problems and the limits of the inspection. This made the summary useful for planning without pretending that a small survey represented every street or household in the area.",
    ],
    hindi: [
      "मौसमी निरीक्षण के बाद क्षेत्र दल ने जल स्रोतों का विवरण दर्ज किया। प्रत्येक प्रविष्टि में स्थान संग्रह की तारीख और माप की इकाई लिखी गई। अलग स्थान के परिणाम बिना कारण एक आंकड़े में नहीं मिलाए गए। आगे जांच वाले नमूने को स्पष्ट चिह्न दिया गया। सारांश तैयार करते समय मूल नोट सुरक्षित रहे।",
      "सामुदायिक बैठक में नाली सार्वजनिक रास्ते और कचरा संग्रह स्थान की स्थिति पर विचार हुआ। नागरिकों ने नियमित रखरखाव से लाभ मिलने वाले स्थान बताए। कार्यालय ने संपर्क व्यक्ति और समीक्षा तारीख के साथ कार्य सूची बनाई। स्वीकृत काम को केवल अनुमति मिलने के कारण पूरा नहीं बताया गया।",
      "दूसरे भ्रमण की रिपोर्ट में निरीक्षण का मिलान कार्य सूची से किया गया। चित्र पर स्थान लिखा गया लेकिन उसे लिखित अभिलेख का विकल्प नहीं माना गया। दल ने बची समस्याएं और निरीक्षण की सीमा बताई। इससे छोटा सर्वे पूरे क्षेत्र की स्थिति होने का दावा किए बिना योजना के लिए उपयोगी बना।",
    ],
  },
  {
    id: "finance", label: "Accounts and purchasing", difficulty: "advanced",
    english: [
      "The accounts assistant received a purchase file containing a request, an approval and a delivery record. These documents served different purposes and were checked separately. The assistant compared the description of the material with the receipt before preparing the payment entry. A change in quantity was explained in writing. The file remained pending if the required authorisation was missing.",
      "The section maintained a simple list of commitments alongside its payment register. An approved purchase was not confused with an amount already paid. At the review meeting, staff explained the difference between the available balance and the funds committed to unfinished work. Clear headings prevented two similar figures from being treated as the same measure.",
      "Before closing the reporting period, another employee checked references, totals and the sequence of entries. Corrections were recorded without removing the original explanation. Personal payment information was shared only when needed for authorised duties. A precise account record supported later review and made routine questions easier to answer, but it did not replace approval by the officer responsible for the expenditure.",
    ],
    hindi: [
      "लेखा सहायक को खरीद की फाइल मिली जिसमें मांग स्वीकृति और सामग्री प्राप्ति का अभिलेख था। इन पत्रों का उद्देश्य अलग था इसलिए जांच भी अलग हुई। भुगतान प्रविष्टि बनाने से पहले सामग्री विवरण का मिलान रसीद से किया गया। मात्रा में बदलाव का लिखित कारण रखा गया। जरूरी अनुमति न होने पर फाइल लंबित रही।",
      "अनुभाग ने भुगतान पंजी के साथ प्रतिबद्ध राशि की सूची रखी। स्वीकृत खरीद को चुकाई गई राशि नहीं माना गया। बैठक में उपलब्ध शेष और अधूरे काम के लिए निर्धारित धन का अंतर समझाया गया। स्पष्ट शीर्षकों से मिलते हुए आंकड़ों को एक माप मानने की गलती कम हुई।",
      "रिपोर्ट अवधि पूरी होने से पहले दूसरे कर्मचारी ने संदर्भ कुल और प्रविष्टि क्रम जांचा। मूल कारण हटाए बिना सुधार दर्ज हुआ। निजी भुगतान जानकारी केवल अधिकृत काम के लिए दी गई। सही लेखा अभिलेख से बाद की समीक्षा और सामान्य प्रश्नों का उत्तर आसान हुआ लेकिन व्यय अधिकारी की अनुमति का स्थान नहीं लिया गया।",
    ],
  },
  {
    id: "digital-services", label: "Digital service operations", difficulty: "standard",
    english: [
      "The service desk helped a citizen track an application submitted through an online portal. The assistant checked the transaction reference rather than asking for a password. The status message explained the next step and the department responsible for it. If the connection failed, the employee recorded the visible error and verified whether the request had been accepted before trying again.",
      "A team preparing a public form tested its labels with people who had not designed it. They checked keyboard navigation, the order of fields and the explanation shown after a missing entry. Instructions did not depend on colour alone. The form asked only for information needed for the service and described how an applicant could seek help.",
      "When a revised version was introduced, the office kept a short change record. Staff knew which instructions had changed and which older requests still required attention. A successful screen message was not treated as proof that every later step had finished. Clear records, careful verification and respectful communication made the service easier to use without hiding its practical limits.",
    ],
    hindi: [
      "सेवा केंद्र ने नागरिक को ऑनलाइन आवेदन की स्थिति जानने में सहायता दी। सहायक ने पासवर्ड मांगने के स्थान पर संदर्भ संख्या जांची। स्थिति संदेश में अगला चरण और जिम्मेदार विभाग बताया गया। संपर्क टूटने पर कर्मचारी ने दिखाई गई त्रुटि दर्ज की और फिर से प्रयास करने से पहले आवेदन स्वीकार होने की जांच की।",
      "सार्वजनिक प्रपत्र तैयार करने वाले दल ने नए उपयोगकर्ताओं से शीर्षक और निर्देश पढ़वाए। उन्होंने कुंजी से संचालन प्रविष्टि क्रम और अधूरी सूचना के संदेश जांचे। निर्देश केवल रंग पर निर्भर नहीं थे। प्रपत्र ने सेवा के लिए जरूरी जानकारी मांगी और सहायता पाने का तरीका बताया।",
      "नया संस्करण आने पर कार्यालय ने बदलाव का छोटा अभिलेख रखा। कर्मचारियों को पता था कि कौन से निर्देश बदले और पुराने अनुरोध पर क्या काम बचा था। सफल संदेश को हर अगला चरण पूरा होने का प्रमाण नहीं माना गया। स्पष्ट रिकॉर्ड और सावधानी से सत्यापन ने सेवा की सुविधा बढ़ाई बिना उसकी सीमा छिपाए।",
    ],
  },
];

interface ProfilePaperBinding {
  readonly language: TypingLanguageCode;
  readonly fullMinimumWords: number;
  readonly cycle: string;
  readonly cycleKind?: ExamPaper["cycleKind"];
  readonly layouts: readonly ReadyTypingLayoutId[];
  readonly preferredTopic: ExamPaperTopic;
}

const EN_LAYOUTS = Object.freeze(["english-qwerty"] as const);
const HI_LAYOUTS = Object.freeze(["classic-hindi", "inscript", "remington-gail", "remington-cbi"] as const);
const PRACTICE_HI_LAYOUTS = Object.freeze(["bhashayantra-smart", ...HI_LAYOUTS] as const);

// Deliberately no runtime import of exam-profiles: a paper is a separate entity.
// A parity test fails when a profile is added without deciding its content scope.
const PROFILE_BINDINGS: Readonly<Record<string, ProfilePaperBinding>> = Object.freeze({
  "general-english": { language: "en", fullMinimumWords: 500, cycle: "Untied baseline practice", layouts: EN_LAYOUTS, preferredTopic: "administration" },
  "general-hindi": { language: "hi", fullMinimumWords: 500, cycle: "Untied baseline practice", layouts: PRACTICE_HI_LAYOUTS, preferredTopic: "administration" },
  "ssc-chsl-english": { language: "en", fullMinimumWords: 500, cycle: "CHSL 2026 rule reference", layouts: EN_LAYOUTS, preferredTopic: "administration" },
  "ssc-chsl-hindi": { language: "hi", fullMinimumWords: 500, cycle: "CHSL 2026; Mangal-only Hindi rule", layouts: Object.freeze(["inscript", "remington-gail", "remington-cbi"] as const), preferredTopic: "administration" },
  "rrb-ntpc-english": { language: "en", fullMinimumWords: 500, cycle: "CEN 05/2024; December 2025 CBTST reference", layouts: EN_LAYOUTS, preferredTopic: "railways" },
  "rrb-ntpc-hindi": { language: "hi", fullMinimumWords: 500, cycle: "CEN 05/2024; December 2025 CBTST reference", layouts: Object.freeze(["classic-hindi", "inscript"] as const), preferredTopic: "railways" },
  "dda-stenographer-english": { language: "en", fullMinimumWords: 500, cycle: "DDA Circular 29/2025 reference", layouts: EN_LAYOUTS, preferredTopic: "administration" },
  "dda-stenographer-hindi": { language: "hi", fullMinimumWords: 500, cycle: "DDA Circular 29/2025 reference", layouts: Object.freeze(["remington-gail", "inscript", "remington-cbi"] as const), preferredTopic: "administration" },
  "dsssb-802-23-english": { language: "en", fullMinimumWords: 500, cycle: "Post 802/23; July 2026 instruction reference", layouts: EN_LAYOUTS, preferredTopic: "education" },
  "dsssb-802-23-hindi": { language: "hi", fullMinimumWords: 500, cycle: "Post 802/23; July 2026 instruction reference", layouts: Object.freeze(["classic-hindi", "remington-gail", "inscript"] as const), preferredTopic: "education" },
  "ssc-dest-8000": { language: "en", fullMinimumWords: 520, cycle: "CHSL 2026 skill-test reference", layouts: EN_LAYOUTS, preferredTopic: "finance" },
  "ssc-dest-15000": { language: "en", fullMinimumWords: 880, cycle: "CHSL 2026 higher-speed skill-test reference", layouts: EN_LAYOUTS, preferredTopic: "finance" },
  "cpct-english": { language: "en", fullMinimumWords: 530, cycle: "Retained CPCT v1.4 reference; current cycle unverified", layouts: EN_LAYOUTS, preferredTopic: "digital-services" },
  "cpct-hindi": { language: "hi", fullMinimumWords: 500, cycle: "Retained CPCT v1.4 reference; current cycle unverified", layouts: HI_LAYOUTS, preferredTopic: "digital-services" },
  "rajasthan-hc-english": { language: "en", fullMinimumWords: 500, cycle: "Historical Rajasthan court rule reference, 2017", layouts: EN_LAYOUTS, preferredTopic: "courts" },
  "rajasthan-hc-hindi": { language: "hi", fullMinimumWords: 500, cycle: "Historical Rajasthan court instruction reference, 2017", layouts: HI_LAYOUTS, preferredTopic: "courts" },
  "allahabad-hc-english": { language: "en", fullMinimumWords: 500, cycle: "Allahabad HC clerical Group C 2024-25; English part", layouts: EN_LAYOUTS, preferredTopic: "courts" },
  "allahabad-hc-hindi": { language: "hi", fullMinimumWords: 500, cycle: "Allahabad HC clerical Group C 2024-25; Hindi part", layouts: Object.freeze(["inscript"] as const), preferredTopic: "courts" },
  "bsf-hcm-english": { language: "en", fullMinimumWords: 500, cycle: "Vendor-described BSF HCM pattern; recruitment cycle unverified", cycleKind: "unverified-pattern-practice", layouts: EN_LAYOUTS, preferredTopic: "administration" },
  "bsf-hcm-hindi": { language: "hi", fullMinimumWords: 500, cycle: "Vendor-described BSF HCM pattern; recruitment cycle unverified", cycleKind: "unverified-pattern-practice", layouts: Object.freeze(["classic-hindi", "inscript", "remington-gail"] as const), preferredTopic: "administration" },
  "cbse-jsa-english": { language: "en", fullMinimumWords: 500, cycle: "Vendor-described CBSE JSA pattern; recruitment cycle unverified", cycleKind: "unverified-pattern-practice", layouts: EN_LAYOUTS, preferredTopic: "education" },
  "cbse-jsa-hindi": { language: "hi", fullMinimumWords: 500, cycle: "Vendor-described CBSE JSA pattern; recruitment cycle unverified", cycleKind: "unverified-pattern-practice", layouts: Object.freeze(["classic-hindi", "inscript", "remington-gail"] as const), preferredTopic: "education" },
  "dda-direct-jsa-english": { language: "en", fullMinimumWords: 500, cycle: "DDA Direct Recruitment 2025, JSA post 24", layouts: EN_LAYOUTS, preferredTopic: "administration" },
  "dda-direct-jsa-hindi": { language: "hi", fullMinimumWords: 500, cycle: "DDA Direct Recruitment 2025, JSA post 24", layouts: Object.freeze(["remington-gail"] as const), preferredTopic: "administration" },
  "dda-direct-steno-d-english": { language: "en", fullMinimumWords: 500, cycle: "DDA Direct Recruitment 2025, Stenographer D post 22", layouts: EN_LAYOUTS, preferredTopic: "administration" },
  "dda-direct-steno-d-hindi": { language: "hi", fullMinimumWords: 500, cycle: "DDA Direct Recruitment 2025, Stenographer D post 22", layouts: Object.freeze(["remington-gail"] as const), preferredTopic: "administration" },
  "rrb-ntpc-ug-english": { language: "en", fullMinimumWords: 500, cycle: "RRB UG CEN 06/2024; February 2026 instructions", layouts: EN_LAYOUTS, preferredTopic: "railways" },
  "rrb-ntpc-ug-hindi": { language: "hi", fullMinimumWords: 500, cycle: "RRB UG CEN 06/2024; February 2026 instructions", layouts: Object.freeze(["classic-hindi", "inscript"] as const), preferredTopic: "railways" },
  "rssb-2024-english-speed": { language: "en", fullMinimumWords: 580, cycle: "RSSB combined recruitment 2024; speed paper only", layouts: EN_LAYOUTS, preferredTopic: "digital-services" },
  "rssb-2024-hindi-speed": { language: "hi", fullMinimumWords: 500, cycle: "RSSB 2024; approximate Hindi practice, DevLys unavailable", layouts: Object.freeze(["classic-hindi"] as const), preferredTopic: "digital-services" },
  "ssc-cgl-dest": { language: "en", fullMinimumWords: 520, cycle: "SSC CGL 2026 DEST; about 2000 source units", layouts: EN_LAYOUTS, preferredTopic: "digital-services" },
  "rhc-2022-english-speed": { language: "en", fullMinimumWords: 500, cycle: "Rajasthan HC 2022 recruitment; English speed part only", layouts: EN_LAYOUTS, preferredTopic: "courts" },
  "rhc-2022-hindi-speed": { language: "hi", fullMinimumWords: 500, cycle: "Rajasthan HC 2022 recruitment; Hindi speed part only", layouts: Object.freeze(["classic-hindi"] as const), preferredTopic: "courts" },
});

function countWords(text: string): number {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/u).length : 0;
}

function buildText(language: TypingLanguageCode, start: number, length: ExamPaperLength, minimumWords: number) {
  const paragraphs: string[] = [];
  const topicIds: ExamPaperTopic[] = [];
  const first = TOPICS[start];
  paragraphs.push(...(language === "en" ? first.english : first.hindi));
  topicIds.push(first.id);
  if (length === "full") {
    // Different primary essays and a stable coprime traversal give eight actual
    // content orders, not sixty renamed modulo-generated copies. No paragraph
    // is repeated within a paper, even for the long DEST practice reference.
    for (let offset = 1; countWords(paragraphs.join(" ")) < minimumWords && offset < TOPICS.length; offset += 1) {
      const next = TOPICS[(start + offset * 3) % TOPICS.length];
      topicIds.push(next.id);
      for (const paragraph of language === "en" ? next.english : next.hindi) {
        paragraphs.push(paragraph);
        if (countWords(paragraphs.join(" ")) >= minimumWords) break;
      }
    }
  }
  return { text: paragraphs.join("\n\n").normalize("NFC"), topicIds: Object.freeze(topicIds) };
}

function buildPapers(profileId: string, binding: ProfilePaperBinding): readonly ExamPaper[] {
  const topicOrder = TOPICS.map((_, index) => index);
  const preferredIndex = TOPICS.findIndex((topic) => topic.id === binding.preferredTopic);
  topicOrder.splice(topicOrder.indexOf(preferredIndex), 1);
  topicOrder.unshift(preferredIndex);
  return Object.freeze(topicOrder.flatMap((topicIndex) => (["full", "short"] as const).map((length) => {
    const topic = TOPICS[topicIndex];
    const { text, topicIds } = buildText(binding.language, topicIndex, length, binding.fullMinimumWords);
    const words = text.trim().split(/\s+/u);
    return Object.freeze({
      id: `${profileId}:v1:${topic.id}:${length}`,
      contentRevision: "2026-10-11.v1" as const,
      profileId,
      title: `${topic.label} — ${length === "full" ? "extended paper" : "short drill"}`,
      topic: topic.id,
      topicLabel: topic.label,
      language: binding.language,
      length,
      difficulty: topic.difficulty,
      text,
      wordCount: words.length,
      unicodeCodePointCount: Array.from(text).length,
      averageWordLength: Math.round(words.reduce((count, word) => count + Array.from(word).length, 0) / words.length * 100) / 100,
      compatibleLayoutIds: binding.layouts,
      referenceCycle: binding.cycle,
      cycleKind: binding.cycleKind ?? (profileId.startsWith("general-") ? "untied-practice" as const : "historical-reference-practice" as const),
      provenance: Object.freeze({
        kind: "original-practice" as const,
        author: "BhashaYantra" as const,
        authoredOn: "2026-10-11" as const,
        sourceTopicIds: topicIds,
        note: "Independently authored practice text. Not a previous-year paper, official supplied matter, current-affairs report or reproduction of a competitor passage. A rule-reference cycle does not date this content to that exam.",
      }),
    });
  })));
}

const PAPERS_BY_PROFILE: Readonly<Record<string, readonly ExamPaper[]>> = Object.freeze(
  Object.fromEntries(Object.entries(PROFILE_BINDINGS).map(([id, binding]) => [id, buildPapers(id, binding)])),
);
const EMPTY_PAPERS: readonly ExamPaper[] = Object.freeze([]);

export function listExamPapers(profileId: string, filters: ExamPaperFilters = {}): readonly ExamPaper[] {
  const papers = Object.hasOwn(PAPERS_BY_PROFILE, profileId) ? PAPERS_BY_PROFILE[profileId] : EMPTY_PAPERS;
  const eligible = papers.filter((paper) => (!filters.topic || paper.topic === filters.topic)
    && (!filters.length || paper.length === filters.length)
    && (!filters.difficulty || paper.difficulty === filters.difficulty)
    && (!filters.layoutId || paper.compatibleLayoutIds.includes(filters.layoutId)));
  return Object.freeze(searchPassages(eligible.map(examPaperSearchEntry), filters.query ?? "").map(result => result.value));
}

/** Shared field projection keeps catalogue API and visible library in sync. */
export function examPaperSearchEntry(paper: ExamPaper): PassageSearchEntry<ExamPaper> {
  return { value: paper, title: paper.title,
    metadata: `${paper.title} ${paper.topicLabel} ${paper.topic} ${paper.id} ${paper.referenceCycle} ${paper.provenance.kind} ${paper.difficulty} ${paper.length}`,
    text: paper.text };
}

export function searchExamPapers(profileId: string, filters: ExamPaperFilters = {}): readonly ExamPaper[] {
  return listExamPapers(profileId, filters);
}

/** A paper ID from a different profile is rejected, not silently substituted. */
export function getExamPaper(profileId: string, paperId: string): ExamPaper | undefined {
  return listExamPapers(profileId).find((paper) => paper.id === paperId);
}

export function getExamPaperSource(paper: ExamPaper, layoutId: ReadyTypingLayoutId): ExamPaperSource {
  if (!paper.compatibleLayoutIds.includes(layoutId)) throw new Error("Paper and keyboard layout are incompatible.");
  // Physical comma is ए in these two key maps. As in retained practice, remove
  // punctuation only when necessary; expose the adaptation rather than hide it.
  const target = layoutId === "classic-hindi" || layoutId === "remington-gail"
    ? paper.text.replaceAll(",", "") : paper.text;
  const encoded = unicodeToTypingSource(target, layoutId);
  const decoded = typingSourceToUnicode(encoded.output, layoutId);
  const roundTripExact = decoded.output === target;
  return Object.freeze({
    paperId: paper.id,
    keys: encoded.output,
    target,
    wordCount: countWords(target),
    characterCount: Array.from(encoded.output).length,
    conversionWarnings: encoded.warnings.length + decoded.warnings.length + (roundTripExact ? 0 : 1),
    roundTripExact,
    punctuationAdjusted: target !== paper.text,
  });
}

/** Report honest source/binding quantities, never imply authentic PYQs. */
export function getExamPaperCatalogueSummary() {
  return Object.freeze({ profileCount: Object.keys(PROFILE_BINDINGS).length, topicsPerLanguage: TOPICS.length,
    authoredTopicEssays: TOPICS.length * 2, papersPerProfile: TOPICS.length * 2,
    profilePaperBindings: Object.values(PAPERS_BY_PROFILE).reduce((total, papers) => total + papers.length, 0),
    authenticPreviousYearPapers: 0, contentRevision: "2026-10-11.v1" as const });
}
