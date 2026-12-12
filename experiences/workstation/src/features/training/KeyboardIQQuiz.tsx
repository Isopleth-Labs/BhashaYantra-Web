import { useMemo, useState } from "react";
import { ArrowLeft, ArrowRight, BrainCircuit, Check, RotateCcw, X } from "lucide-react";
import { useI18n } from "@/i18n/I18nProvider";
import "./keyboard-iq-quiz.css";

type Localized = Readonly<{ en: string; hi: string }>;
interface QuizQuestion {
  readonly id: string;
  readonly topic: Localized;
  readonly prompt: Localized;
  readonly options: readonly Localized[];
  readonly answer: number;
  readonly explanation: Localized;
}

const QUESTIONS: readonly QuizQuestion[] = Object.freeze([
  { id: "home-row", topic: { en: "Typing fundamentals", hi: "टाइपिंग की बुनियाद" }, prompt: { en: "In touch typing, what should your fingers do after reaching for a key?", hi: "टच टाइपिंग में किसी कुंजी तक पहुँचने के बाद उँगलियों को क्या करना चाहिए?" }, options: [{ en: "Return toward their home-row position", hi: "अपनी होम-रो स्थिति की ओर लौटें" }, { en: "Stay wherever the last key was", hi: "पिछली कुंजी पर ही रहें" }, { en: "Move both hands to the mouse", hi: "दोनों हाथ माउस पर रखें" }, { en: "Look down and reposition every finger", hi: "नीचे देखकर हर उँगली को फिर रखें" }], answer: 0, explanation: { en: "Returning to a comfortable home position makes the next movement easier to find without looking.", hi: "आरामदायक होम पोज़िशन पर लौटने से अगली कुंजी बिना देखे ढूँढना आसान होता है।" } },
  { id: "accuracy", topic: { en: "Practice method", hi: "अभ्यास का तरीका" }, prompt: { en: "When building typing skill, which habit should come before pushing for speed?", hi: "टाइपिंग कौशल बनाते समय गति बढ़ाने से पहले किस आदत पर ध्यान देना चाहिए?" }, options: [{ en: "Keep accuracy steady, then raise pace gradually", hi: "पहले सटीकता बनाएँ, फिर धीरे-धीरे गति बढ़ाएँ" }, { en: "Type as fast as possible from the first run", hi: "पहले प्रयास से ही जितना तेज़ हो सके टाइप करें" }, { en: "Ignore repeated errors", hi: "बार-बार होने वाली गलतियों को अनदेखा करें" }, { en: "Change keyboard layouts every few minutes", hi: "हर कुछ मिनट में कीबोर्ड लेआउट बदलें" }], answer: 0, explanation: { en: "A reliable movement pattern is easier to speed up than an inaccurate one. Short focused drills help isolate recurring errors.", hi: "सही गति-पैटर्न को तेज़ करना गलत पैटर्न को सुधारने से आसान होता है। छोटे लक्षित अभ्यास बार-बार की गलतियाँ पहचानने में मदद करते हैं।" } },
  { id: "units", topic: { en: "Text and measurement", hi: "टेक्स्ट और माप" }, prompt: { en: "What does a Unicode code-point count represent?", hi: "यूनिकोड कोड-पॉइंट की संख्या क्या बताती है?" }, options: [{ en: "Logical units in retained text; not physical key presses", hi: "टेक्स्ट की तार्किक इकाइयाँ; भौतिक की-प्रेस नहीं" }, { en: "The exact number of times a key was pressed", hi: "कुंजी कितनी बार दबाई गई" }, { en: "The number of words in every language", hi: "हर भाषा में शब्दों की संख्या" }, { en: "The number of visible lines on screen", hi: "स्क्रीन पर दिखने वाली पंक्तियाँ" }], answer: 0, explanation: { en: "A code point is a text unit. One physical action can produce more than one code point, and corrections can remove text after a key was pressed.", hi: "कोड-पॉइंट टेक्स्ट की इकाई है। एक भौतिक क्रिया से कई कोड-पॉइंट बन सकते हैं और सुधार में पहले टाइप किया टेक्स्ट हट सकता है।" } },
  { id: "grapheme", topic: { en: "Hindi and Unicode", hi: "हिन्दी और यूनिकोड" }, prompt: { en: "A Hindi character that looks like one joined cluster may be represented as…", hi: "एक संयुक्त हिन्दी अक्षर, जो एक समूह जैसा दिखता है, टेक्स्ट में कैसे दर्शाया जा सकता है?" }, options: [{ en: "Several code points forming one perceived grapheme", hi: "कई कोड-पॉइंट मिलकर एक दिखने वाला ग्रैफीम बना सकते हैं" }, { en: "Always exactly one byte", hi: "हमेशा ठीक एक बाइट" }, { en: "Only a font name", hi: "सिर्फ़ फ़ॉन्ट के नाम से" }, { en: "A physical key count", hi: "भौतिक कुंजियों की संख्या से" }], answer: 0, explanation: { en: "Unicode sequences can combine consonants, virama and marks. Code points, graphemes, layout input and physical key events are separate measures.", hi: "यूनिकोड में व्यंजन, विराम और मात्राएँ जुड़ सकती हैं। कोड-पॉइंट, ग्रैफीम, लेआउट इनपुट और भौतिक की-प्रेस अलग माप हैं।" } },
  { id: "correction", topic: { en: "Result interpretation", hi: "परिणाम को समझना" }, prompt: { en: "You fix a typo before submitting. Which statement can still be true?", hi: "आप जमा करने से पहले टाइपो सुधारते हैं। कौन-सी बात फिर भी सही हो सकती है?" }, options: [{ en: "The final text is correct, while correction actions are recorded separately", hi: "अंतिम टेक्स्ट सही है, जबकि सुधार की क्रियाएँ अलग दर्ज हैं" }, { en: "The correction never happened", hi: "सुधार हुआ ही नहीं" }, { en: "The correction count is the same as the word count", hi: "सुधारों की संख्या शब्दों की संख्या के बराबर है" }, { en: "The score becomes an official result", hi: "स्कोर आधिकारिक परिणाम बन जाता है" }], answer: 0, explanation: { en: "Final-text accuracy and typing history answer different questions. A report should keep them separate.", hi: "अंतिम टेक्स्ट की सटीकता और टाइपिंग का इतिहास अलग बातें बताते हैं। रिपोर्ट में दोनों अलग रहने चाहिए।" } },
  { id: "layout-font", topic: { en: "Keyboard setup", hi: "कीबोर्ड सेटअप" }, prompt: { en: "What is the difference between a keyboard layout and a display font?", hi: "कीबोर्ड लेआउट और डिस्प्ले फ़ॉन्ट में क्या अंतर है?" }, options: [{ en: "Layout maps key input; font changes how text is drawn", hi: "लेआउट कुंजी इनपुट तय करता है; फ़ॉन्ट टेक्स्ट का रूप बदलता है" }, { en: "They are the same setting", hi: "दोनों एक ही सेटिंग हैं" }, { en: "Font determines exam scoring", hi: "फ़ॉन्ट परीक्षा का स्कोर तय करता है" }, { en: "Layout only changes screen brightness", hi: "लेआउट सिर्फ़ स्क्रीन की चमक बदलता है" }], answer: 0, explanation: { en: "Choose the required input layout first. A font can affect legibility, but it does not select the keystroke mapping.", hi: "पहले आवश्यक इनपुट लेआउट चुनें। फ़ॉन्ट पढ़ने में मदद करता है, पर कुंजी-मिलान नहीं चुनता।" } },
  { id: "timer", topic: { en: "Timed sessions", hi: "समयबद्ध सत्र" }, prompt: { en: "During an ordinary timed rehearsal, what should happen when you switch to another browser tab?", hi: "सामान्य समयबद्ध अभ्यास में दूसरे ब्राउज़र टैब पर जाने पर क्या होना चाहिए?" }, options: [{ en: "The clock continues; returning to the page refreshes the display", hi: "घड़ी चलती रहती है; लौटने पर समय फिर दिखता है" }, { en: "The clock secretly pauses", hi: "घड़ी अपने-आप रुक जाती है" }, { en: "The clock restarts from zero", hi: "घड़ी शून्य से फिर शुरू होती है" }, { en: "The result is automatically certified", hi: "परिणाम अपने-आप प्रमाणित हो जाता है" }], answer: 0, explanation: { en: "A timed rehearsal should not gain extra time just because the browser was backgrounded. The displayed clock may catch up when the tab becomes active again.", hi: "ब्राउज़र पीछे जाने से अभ्यास को अतिरिक्त समय नहीं मिलना चाहिए। टैब लौटने पर दिखने वाली घड़ी बीते समय के अनुसार अपडेट हो सकती है।" } },
  { id: "font-proof", topic: { en: "Exam readiness", hi: "परीक्षा की तैयारी" }, prompt: { en: "Does a similar-looking practice screen prove that an exam's official interface was reproduced?", hi: "क्या मिलता-जुलता अभ्यास पेज यह साबित करता है कि आधिकारिक परीक्षा इंटरफ़ेस वैसा ही है?" }, options: [{ en: "No; the current official notice and verified environment are the authority", hi: "नहीं; वर्तमान आधिकारिक सूचना और सत्यापित वातावरण ही आधार हैं" }, { en: "Yes, any dark screen proves it", hi: "हाँ, कोई भी डार्क स्क्रीन इसका प्रमाण है" }, { en: "Yes, if the font is large", hi: "हाँ, अगर फ़ॉन्ट बड़ा है" }, { en: "Yes, if the passage is long", hi: "हाँ, अगर पैसेज लंबा है" }], answer: 0, explanation: { en: "A local rehearsal is a learning tool, not a certificate. Rules and interface details must be tied to the relevant exam cycle and authoritative source.", hi: "स्थानीय अभ्यास सीखने का साधन है, प्रमाणपत्र नहीं। नियम और इंटरफ़ेस संबंधित परीक्षा चक्र के आधिकारिक स्रोत से जाँचे जाने चाहिए।" } },
]);

function shuffledQuestions() {
  const questions = [...QUESTIONS];
  for (let index = questions.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    [questions[index], questions[swapIndex]] = [questions[swapIndex], questions[index]];
  }
  return questions.map(question => {
    const options = question.options.map((option, optionIndex) => ({ option, optionIndex }));
    for (let index = options.length - 1; index > 0; index -= 1) {
      const swapIndex = Math.floor(Math.random() * (index + 1));
      [options[index], options[swapIndex]] = [options[swapIndex], options[index]];
    }
    return Object.freeze({ ...question, options: Object.freeze(options.map(item => item.option)), answer: options.findIndex(item => item.optionIndex === question.answer) });
  });
}

const COPY = {
  en: { eyebrow: "Keyboard IQ · local learning check", title: "Know the craft behind every keystroke.", intro: "A short, original check on typing fundamentals, Hindi text, measurement and exam practice. Not an official exam or qualification.", begin: "Begin 8 questions", next: "Next question", previous: "Previous", finish: "See my result", restart: "Try again", question: "Question", correct: "Correct", incorrect: "Review this one", explanation: "Why this is right", result: "Your learning check", ready: "Strong foundations", developing: "Good progress", review: "A few ideas to revisit", score: "Correct answers", done: "Completed", of: "of", statusCorrect: "Correct", statusWrong: "Review", select: "Choose one answer to continue", end: "Back to questions", all: "All questions", privacy: "Answers stay in this page session. Nothing is sent or saved to an account." },
  hi: { eyebrow: "कीबोर्ड ज्ञान · स्थानीय अभ्यास", title: "हर की-प्रेस के पीछे की समझ जानें।", intro: "टाइपिंग की बुनियाद, हिन्दी टेक्स्ट, माप और परीक्षा-अभ्यास पर छोटा मौलिक ज्ञान-अभ्यास। यह आधिकारिक परीक्षा या योग्यता नहीं है।", begin: "8 प्रश्न शुरू करें", next: "अगला प्रश्न", previous: "पिछला", finish: "परिणाम देखें", restart: "फिर से करें", question: "प्रश्न", correct: "सही", incorrect: "इसे दोहराएँ", explanation: "यह सही क्यों है", result: "आपका अभ्यास परिणाम", ready: "मजबूत बुनियाद", developing: "अच्छी प्रगति", review: "कुछ बातें फिर से देखें", score: "सही उत्तर", done: "पूरा हुआ", of: "में से", statusCorrect: "सही", statusWrong: "दोहराएँ", select: "जारी रखने के लिए एक उत्तर चुनें", end: "प्रश्नों पर लौटें", all: "सभी प्रश्न", privacy: "उत्तर इसी पेज सत्र में रहते हैं। कुछ भेजा या खाते में सेव नहीं होता।" },
} as const;

export function KeyboardIQQuiz() {
  const { language } = useI18n();
  const hi = language === "hi";
  const copy = hi ? COPY.hi : COPY.en;
  const [started, setStarted] = useState(false);
  const [sessionQuestions, setSessionQuestions] = useState<readonly QuizQuestion[]>(QUESTIONS);
  const [questionIndex, setQuestionIndex] = useState(0);
  const [answers, setAnswers] = useState<readonly (number | null)[]>(() => sessionQuestions.map(() => null));
  const [reviewAll, setReviewAll] = useState(false);
  const score = useMemo(() => answers.reduce<number>((total, answer, index) => total + (answer === sessionQuestions[index].answer ? 1 : 0), 0), [answers, sessionQuestions]);
  const current = sessionQuestions[questionIndex];
  const selected = answers[questionIndex];
  const finished = started && answers.every(answer => answer !== null);

  function begin() { const next = shuffledQuestions(); setSessionQuestions(next); setAnswers(next.map(() => null)); setQuestionIndex(0); setReviewAll(false); setStarted(true); }
  function choose(option: number) { if (selected !== null) return; setAnswers(previous => previous.map((answer, index) => index === questionIndex ? option : answer)); }
  function advance() {
    if (selected === null) return;
    if (questionIndex === sessionQuestions.length - 1) setReviewAll(true);
    else setQuestionIndex(index => index + 1);
  }
  function goBack() { setQuestionIndex(index => Math.max(0, index - 1)); }
  function reviewQuestion(index: number) { setQuestionIndex(index); setReviewAll(false); }

  if (!started) return <section className="keyboard-iq" aria-labelledby="keyboard-iq-title">
    <header className="keyboard-iq-hero"><span className="keyboard-iq-icon"><BrainCircuit aria-hidden="true" /></span><span className="keyboard-iq-eyebrow">{copy.eyebrow}</span><h1 id="keyboard-iq-title">{hi ? "हर की-प्रेस के पीछे की समझ जानें।" : <>Know the craft behind<br /><em>every keystroke.</em></>}</h1><p>{copy.intro}</p><div className="keyboard-iq-meta"><span>08 {hi ? "प्रश्न" : "questions"}</span><span>·</span><span>{hi ? "लगभग 3 मिनट" : "About 3 minutes"}</span><span>·</span><span>{hi ? "स्थानीय और निजी" : "Local and private"}</span></div><button type="button" className="keyboard-iq-primary" onClick={begin}>{copy.begin}<ArrowRight aria-hidden="true" /></button></header>
    <p className="keyboard-iq-privacy">{copy.privacy}</p>
  </section>;

  if (finished && reviewAll) return <section className="keyboard-iq" aria-labelledby="keyboard-iq-result-title">
    <header className="keyboard-iq-result-head"><span className="keyboard-iq-eyebrow">{copy.result}</span><h1 id="keyboard-iq-result-title">{score >= 7 ? copy.ready : score >= 5 ? copy.developing : copy.review}</h1><p>{copy.score}: <strong>{score} {copy.of} {sessionQuestions.length}</strong> · {Math.round(score / sessionQuestions.length * 100)}%</p><button type="button" className="keyboard-iq-primary" onClick={begin}><RotateCcw aria-hidden="true" />{copy.restart}</button></header>
    <div className="keyboard-iq-review-list">{sessionQuestions.map((item, index) => { const correct = answers[index] === item.answer; return <article key={item.id} className={correct ? "is-correct" : "is-incorrect"}><span className="keyboard-iq-review-mark">{correct ? <Check aria-hidden="true" /> : <X aria-hidden="true" />}</span><div><span className="keyboard-iq-eyebrow">{hi ? item.topic.hi : item.topic.en} · {copy.question} {index + 1}</span><h2>{hi ? item.prompt.hi : item.prompt.en}</h2><p><strong>{hi ? item.options[item.answer].hi : item.options[item.answer].en}</strong></p><p>{hi ? item.explanation.hi : item.explanation.en}</p></div><button type="button" onClick={() => reviewQuestion(index)}>{copy.end}</button></article>; })}</div>
    <p className="keyboard-iq-privacy">{copy.privacy}</p>
  </section>;

  return <section className="keyboard-iq" aria-labelledby="keyboard-iq-title">
    <div className="keyboard-iq-progress"><div><span>{hi ? current.topic.hi : current.topic.en}</span><strong>{String(questionIndex + 1).padStart(2, "0")} <small>{copy.of} {sessionQuestions.length.toString().padStart(2, "0")}</small></strong></div><progress value={answers.filter(answer => answer !== null).length} max={sessionQuestions.length} aria-label={`${copy.done}: ${answers.filter(answer => answer !== null).length} ${copy.of} ${sessionQuestions.length}`} /></div>
    <article className="keyboard-iq-question" aria-live="polite"><span className="keyboard-iq-eyebrow">{copy.question} {questionIndex + 1}</span><h1 id="keyboard-iq-title">{hi ? current.prompt.hi : current.prompt.en}</h1>
      <fieldset className="keyboard-iq-options"><legend className="sr-only">{hi ? current.prompt.hi : current.prompt.en}</legend>{current.options.map((option, index) => <label key={index} className={selected === index ? index === current.answer ? "selected correct" : "selected incorrect" : selected !== null && index === current.answer ? "correct" : ""}><input type="radio" name={`quiz-${current.id}`} checked={selected === index} disabled={selected !== null} onChange={() => choose(index)} /><span className="keyboard-iq-option-letter">{String.fromCharCode(65 + index)}</span><span>{hi ? option.hi : option.en}</span>{selected !== null && index === current.answer && <Check aria-label={copy.correct} />}{selected === index && index !== current.answer && <X aria-label={copy.incorrect} />}</label>)}</fieldset>
      {selected !== null ? <div className="keyboard-iq-explanation"><strong>{selected === current.answer ? copy.correct : copy.incorrect}</strong><span>{hi ? current.explanation.hi : current.explanation.en}</span></div> : <p className="keyboard-iq-select-hint">{copy.select}</p>}
      <footer className="keyboard-iq-question-actions"><button type="button" className="keyboard-iq-secondary" onClick={goBack} disabled={questionIndex === 0}><ArrowLeft aria-hidden="true" />{copy.previous}</button><button type="button" className="keyboard-iq-primary" onClick={advance} disabled={selected === null}>{questionIndex === sessionQuestions.length - 1 ? copy.finish : copy.next}<ArrowRight aria-hidden="true" /></button></footer>
    </article><p className="keyboard-iq-privacy">{copy.privacy}</p>
  </section>;
}
