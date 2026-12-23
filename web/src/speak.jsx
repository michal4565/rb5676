// A microphone button on a text box: click, speak, and the browser types the words.
import { useEffect, useRef, useState } from 'react';
import { Mic, Square } from 'lucide-react';
import { useApp } from './lib.jsx';

const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
const WHY = {
  'not-allowed': 'The browser may not use the microphone. Click the icon left of the address, allow it, and try again.',
  'service-not-allowed': 'Speech is switched off in this browser. Please type the text.',
  network: 'The speech service of the browser cannot be reached from here. Please type the text.',
  'audio-capture': 'No microphone was found.',
};
let stopOther = () => {}; // only one box listens at a time

/** Types into the box as a person would, so every kind of form notices it. */
function typeInto(box, words) {
  const text = box.value && !/\s$/.test(box.value) ? `${box.value} ${words}` : box.value + words;
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(box), 'value').set.call(box, text);
  box.dispatchEvent(new Event('input', { bubbles: true }));
}

/** On the computer itself when the browser can do that. Then no sound leaves it. */
async function stayLocal(listener) {
  const wanted = { langs: [listener.lang], processLocally: true };
  const answer = await Recognition.available?.(wanted).catch(() => '');
  if (answer === 'available') listener.processLocally = true;
}

/** Put this around one input or textarea. Without speech in the browser, only the box is shown. */
export function Speak({ children }) {
  const { status, say } = useApp();
  const around = useRef();
  const listener = useRef(null);
  const [listening, setListening] = useState(false);
  const [heard, setHeard] = useState('');
  useEffect(() => () => listener.current?.abort(), []);
  if (!Recognition || !status.speech || !isSecureContext) return children;

  const start = async () => {
    stopOther();
    const box = around.current.querySelector('input, textarea');
    const it = new Recognition();
    listener.current = it;
    it.lang = navigator.language || 'en-US';
    it.continuous = true;
    it.interimResults = true;
    it.onresult = (e) => {
      let unfinished = '';
      for (const result of [...e.results].slice(e.resultIndex)) {
        if (result.isFinal) typeInto(box, result[0].transcript.trim());
        else unfinished += result[0].transcript;
      }
      setHeard(unfinished);
    };
    it.onerror = (e) => WHY[e.error] && say(WHY[e.error], 'bad');
    it.onend = () => {
      setListening(false);
      setHeard('');
      if (box.isConnected) box.focus();
    };
    stopOther = () => it.stop();
    setListening(true);
    await stayLocal(it);
    try {
      it.start();
    } catch {
      setListening(false);
    }
  };
  const label = listening ? 'Stop listening' : 'Speak instead of typing';
  return (
    <span ref={around} className={`speak ${listening ? 'listening' : ''}`}>
      {children}
      <button
        type="button"
        className="icon"
        aria-label={label}
        aria-pressed={listening}
        title={label}
        onClick={listening ? () => listener.current.stop() : start}
      >
        {listening ? <Square size={14} aria-hidden="true" /> : <Mic size={16} aria-hidden="true" />}
      </button>
      {listening && (
        <span className="heard small" role="status">
          {heard || 'Listening. Speak now, and click the square when you are done.'}
        </span>
      )}
    </span>
  );
}
