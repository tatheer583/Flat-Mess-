import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Check,
  ChefHat,
  KeyRound,
  MessageSquare,
  Send,
  Trash2,
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import {
  readUserGeminiApiKey,
  saveUserGeminiApiKey,
  sendMessChatApi,
} from '../lib/api';
import type { AssistantRole, ChatMessageItem, MessState } from '../lib/types';

interface MessAssistantDrawerProps {
  state: MessState;
  messages: ChatMessageItem[];
  onAppendMessages: (
    userMessage: Omit<ChatMessageItem, 'id' | 'createdAt'>,
    modelMessage: Omit<ChatMessageItem, 'id' | 'createdAt'>,
  ) => Promise<void> | void;
  onClearMessages: () => Promise<void> | void;
}

const STARTER_PROMPTS: Record<AssistantRole, string[]> = {
  chef: [
    'Whose cooking turn is today, and what is the full method for tonight’s dish?',
    'List the required products and cooking steps for Saturday Karahi.',
  ],
  budget: [
    'Check our monthly budget status and tell me who owes whom right now.',
    'Summarize this month’s spending by category and suggest mess savings.',
  ],
};

export function MessAssistantDrawer({
  state,
  messages,
  onAppendMessages,
  onClearMessages,
}: MessAssistantDrawerProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [assistantRole, setAssistantRole] = useState<AssistantRole>('chef');
  const [fastMode, setFastMode] = useState(false);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [pendingPrompt, setPendingPrompt] = useState<string | null>(null);
  const [lastFailedPrompt, setLastFailedPrompt] = useState<string | null>(null);
  const [errorText, setErrorText] = useState('');
  const [showKeyPanel, setShowKeyPanel] = useState(false);
  const [apiKeyInput, setApiKeyInput] = useState(() => readUserGeminiApiKey());
  const [hasCustomKey, setHasCustomKey] = useState(() => Boolean(readUserGeminiApiKey()));
  const [keySavedNotice, setKeySavedNotice] = useState(false);
  const threadEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    const focusTimer = window.setTimeout(() => inputRef.current?.focus(), 120);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.clearTimeout(focusTimer);
    };
  }, [isOpen]);

  useEffect(() => {
    if (isOpen && threadEndRef.current) {
      threadEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [isOpen, messages.length, sending, pendingPrompt]);

  const submitPrompt = async (promptText: string) => {
    const clean = promptText.trim();
    if (!clean || sending) return;

    setErrorText('');
    setLastFailedPrompt(null);
    setPendingPrompt(clean);
    setSending(true);
    try {
      const history = messages.slice(-16).map((m) => ({
        role: m.role,
        text: m.text,
      }));
      const res = await sendMessChatApi({
        message: clean,
        history,
        assistantRole,
        fastMode,
        fullState: state,
        messSnapshot: {
          flatName: state.flatName,
          currency: state.currency,
          monthlyBudgetLimit: state.monthlyBudgetLimit,
          flatmates: state.flatmates.map((f) => ({ id: f.id, name: f.name })),
          rotaStartDate: state.rotaStartDate,
          cookingPauses: state.cookingPauses,
          cookOverrides: state.cookOverrides,
          weeklyMenu: state.weeklyMenu,
          expenses: state.expenses,
        },
      });
      setDraft('');
      await onAppendMessages(
        { role: 'user', assistantRole, text: clean },
        { role: 'model', assistantRole, text: res.reply },
      );
    } catch (err) {
      setLastFailedPrompt(clean);
      setErrorText(
        err instanceof Error
          ? err.message
          : 'Unable to reach Mess Assistant right now.',
      );
    } finally {
      setPendingPrompt(null);
      setSending(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submitPrompt(draft);
  };

  return (
    <>
      <AnimatePresence>
        {!isOpen ? (
          <motion.button
            key="mess-assistant-fab"
            type="button"
            initial={{ opacity: 0, scale: 0.94, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.94, y: 8 }}
            whileHover={{ scale: 1.03 }}
            whileTap={{ scale: 0.96 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            onClick={() => setIsOpen(true)}
            aria-label="Open Mess Assistant"
            className="fixed bottom-5 right-5 z-40 inline-flex items-center gap-2 px-4 py-3 rounded-xl bg-[#1B4D3E] text-white text-sm font-medium shadow-lg hover:bg-[#143B2F] transition-colors min-h-[44px] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1B4D3E]"
          >
            <MessageSquare className="w-4 h-4" aria-hidden="true" />
            <span>Mess Assistant</span>
          </motion.button>
        ) : null}
      </AnimatePresence>

      <AnimatePresence>
        {isOpen ? (
          <>
            <motion.div
              key="mess-assistant-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.14 }}
              onClick={() => setIsOpen(false)}
              aria-hidden="true"
              className="fixed inset-0 z-40 bg-stone-950/20 backdrop-blur-[1px]"
            />
            <motion.div
              key="mess-assistant-panel"
              role="dialog"
              aria-label="Mess Assistant"
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="fixed top-0 right-0 z-50 h-dvh pb-[env(safe-area-inset-bottom)] w-full max-w-md bg-[#FFFDF9] border-l border-[#E7DEC9] shadow-2xl flex flex-col"
            >
              {/* Header */}
              <div className="px-5 py-4 border-b border-[#E7DEC9] space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-semibold text-stone-900">
                      Mess Assistant
                    </h2>
                    <p className="text-xs text-stone-500">
                      Multi-turn kitchen &amp; budget guidance for {state.flatName}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setShowKeyPanel((v) => !v)}
                      aria-label="Configure Gemini API key"
                      aria-expanded={showKeyPanel}
                      title={
                        hasCustomKey
                          ? 'Gemini API key connected (browser only)'
                          : 'Optional: connect your own Gemini API key'
                      }
                      className={`p-2 rounded-lg border cursor-pointer transition-colors ${
                        hasCustomKey || showKeyPanel
                          ? 'border-[#1B4D3E] bg-emerald-50 text-[#1B4D3E]'
                          : 'border-[#E7DEC9] text-stone-600 hover:bg-[#F5EFE1]'
                      }`}
                    >
                      <KeyRound className="w-4 h-4" aria-hidden="true" />
                    </button>
                    {messages.length > 0 ? (
                      <button
                        type="button"
                        onClick={() => void onClearMessages()}
                        aria-label="Clear chat history"
                        className="p-2 rounded-lg border border-[#E7DEC9] text-stone-600 hover:bg-[#F5EFE1] cursor-pointer"
                        title="Clear chat"
                      >
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => setIsOpen(false)}
                      aria-label="Close Mess Assistant"
                      className="p-2 rounded-lg border border-[#E7DEC9] text-stone-600 hover:bg-[#F5EFE1] cursor-pointer"
                    >
                      <X className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                {showKeyPanel ? (
                  <div className="p-3 rounded-xl border border-[#E7DEC9] bg-[#F5EFE1] space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor="user-gemini-key" className="font-semibold text-stone-800">
                        Gemini API Key (Optional)
                      </label>
                      <span className="text-[11px] text-stone-500">
                        {hasCustomKey ? 'Gemini AI active' : 'Built-in helper active'}
                      </span>
                    </div>
                    <p className="text-[11px] text-stone-600 leading-relaxed">
                      Saved only in this browser. Leave empty to use the built-in Mess Assistant powered by your live flat data.
                    </p>
                    <div className="flex items-center gap-1.5">
                      <input
                        id="user-gemini-key"
                        type="password"
                        placeholder="Paste AIza... Gemini key"
                        value={apiKeyInput}
                        onChange={(e) => setApiKeyInput(e.target.value)}
                        className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-[#E7DEC9] bg-[#FFFDF9] text-xs font-mono text-stone-900 focus:outline-none focus:border-[#1B4D3E]"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          saveUserGeminiApiKey(apiKeyInput);
                          setHasCustomKey(Boolean(apiKeyInput.trim()));
                          setErrorText('');
                          setKeySavedNotice(true);
                          window.setTimeout(() => setKeySavedNotice(false), 1800);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#1B4D3E] text-white text-xs font-medium hover:bg-[#143B2F] cursor-pointer shrink-0"
                      >
                        {keySavedNotice ? (
                          <>
                            <Check className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Saved</span>
                          </>
                        ) : (
                          <span>Save</span>
                        )}
                      </button>
                      {hasCustomKey ? (
                        <button
                          type="button"
                          onClick={() => {
                            setApiKeyInput('');
                            saveUserGeminiApiKey('');
                            setHasCustomKey(false);
                            setErrorText('');
                          }}
                          className="px-2 py-1.5 rounded-lg border border-[#E7DEC9] bg-[#FFFDF9] text-stone-600 hover:text-stone-900 text-xs cursor-pointer shrink-0"
                        >
                          Clear
                        </button>
                      ) : null}
                    </div>
                  </div>
                ) : null}

                {/* Role Switcher & Fast Mode */}
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="inline-flex rounded-lg border border-[#E7DEC9] bg-[#F5EFE1] p-0.5">
                    <button
                      type="button"
                      onClick={() => setAssistantRole('chef')}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                        assistantRole === 'chef'
                          ? 'bg-[#FFFDF9] text-stone-900 shadow-xs'
                          : 'text-stone-600 hover:text-stone-900'
                      }`}
                    >
                      <ChefHat className="w-3.5 h-3.5 text-[#1B4D3E]" aria-hidden="true" />
                      <span>Mess Chef</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setAssistantRole('budget')}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                        assistantRole === 'budget'
                          ? 'bg-[#FFFDF9] text-stone-900 shadow-xs'
                          : 'text-stone-600 hover:text-stone-900'
                      }`}
                    >
                      <Wallet className="w-3.5 h-3.5 text-[#1B4D3E]" aria-hidden="true" />
                      <span>Budget Advisor</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => setFastMode((v) => !v)}
                    aria-pressed={fastMode}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                      fastMode
                        ? 'border-[#1B4D3E] bg-emerald-50 text-[#1B4D3E]'
                        : 'border-[#E7DEC9] bg-[#FFFDF9] text-stone-600 hover:bg-[#F5EFE1]'
                    }`}
                  >
                    <Zap className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Fast mode</span>
                  </button>
                </div>
              </div>

              {/* Scrollable Thread */}
              <div className="flex-1 overflow-y-auto p-5 space-y-4 bg-[#FBF6EB]">
                {messages.length === 0 && !pendingPrompt ? (
                  <div className="space-y-4">
                    <div className="bg-[#FFFDF9] border border-[#E7DEC9] rounded-xl p-4 space-y-1.5">
                      <p className="text-sm font-semibold text-stone-900">
                        {assistantRole === 'chef'
                          ? 'Mess Chef mode active'
                          : 'Budget Advisor mode active'}
                      </p>
                      <p className="text-xs text-stone-600 leading-relaxed">
                        {assistantRole === 'chef'
                          ? 'Ask for ingredient quantities scaled to your flatmates, quick prep sequences, or dinner swaps.'
                          : 'Ask about monthly spend pacing, category savings, or who owes whom in the current ledger.'}
                      </p>
                    </div>

                    <div className="space-y-2">
                      <p className="text-xs font-medium text-stone-500">
                        Suggested questions
                      </p>
                      {STARTER_PROMPTS[assistantRole].map((prompt) => (
                        <button
                          key={prompt}
                          type="button"
                          onClick={() => void submitPrompt(prompt)}
                          disabled={sending}
                          className="w-full text-left px-3.5 py-2.5 rounded-xl border border-[#E7DEC9] bg-[#FFFDF9] text-xs text-stone-800 hover:bg-[#F5EFE1] transition-colors cursor-pointer disabled:opacity-50"
                        >
                          {prompt}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  messages.map((msg) => {
                    const isUser = msg.role === 'user';
                    return (
                      <motion.div
                        key={msg.id}
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.2 }}
                        className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
                      >
                        <div
                          className={`max-w-[85%] rounded-xl px-4 py-3 text-xs leading-relaxed whitespace-pre-wrap ${
                            isUser
                              ? 'bg-[#1B4D3E] text-white'
                              : 'bg-[#FFFDF9] border border-[#E7DEC9] text-stone-800'
                          }`}
                        >
                          {!isUser ? (
                            <div className="text-[11px] font-semibold text-[#1B4D3E] mb-1">
                              {msg.assistantRole === 'budget'
                                ? 'Budget Advisor'
                                : 'Mess Chef'}
                            </div>
                          ) : null}
                          {msg.text}
                        </div>
                      </motion.div>
                    );
                  })
                )}

                {pendingPrompt ? (
                  <div className="flex justify-end">
                    <div className="max-w-[85%] rounded-xl px-4 py-3 text-xs leading-relaxed whitespace-pre-wrap bg-[#1B4D3E]/85 text-white">
                      {pendingPrompt}
                    </div>
                  </div>
                ) : null}

                {sending ? (
                  <div className="flex justify-start" aria-live="polite">
                    <div className="bg-[#FFFDF9] border border-[#E7DEC9] rounded-xl px-4 py-3 text-xs text-stone-500">
                      Thinking...
                    </div>
                  </div>
                ) : null}

                <div ref={threadEndRef} />
              </div>

              {/* Error Banner */}
              {errorText ? (
                <div
                  role="alert"
                  className="mx-4 mt-3 flex items-start justify-between gap-2 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800"
                >
                  <div className="flex items-start gap-2 min-w-0">
                    <AlertCircle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" aria-hidden="true" />
                    <div className="space-y-1.5">
                      <p className="leading-relaxed">{errorText}</p>
                      {lastFailedPrompt ? (
                        <button
                          type="button"
                          onClick={() => void submitPrompt(lastFailedPrompt)}
                          className="inline-flex items-center px-2.5 py-1 rounded border border-red-300 bg-white text-[11px] font-medium text-red-800 hover:bg-red-100 cursor-pointer"
                        >
                          Retry message
                        </button>
                      ) : null}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setErrorText('');
                      setLastFailedPrompt(null);
                    }}
                    aria-label="Dismiss assistant error"
                    className="p-1 rounded text-red-700 hover:bg-red-100 cursor-pointer shrink-0"
                  >
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              ) : null}

              {/* Composer */}
              <form
                onSubmit={handleSubmit}
                className="p-4 border-t border-[#E7DEC9] bg-[#FFFDF9] flex items-center gap-2"
              >
                <label htmlFor="mess-assistant-input" className="sr-only">
                  Ask Mess Assistant
                </label>
                <input
                  ref={inputRef}
                  id="mess-assistant-input"
                  type="text"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder={
                    assistantRole === 'chef'
                      ? 'Ask about tonight’s cooking or menu...'
                      : 'Ask about budget limit or flat expenses...'
                  }
                  disabled={sending}
                  className="flex-1 px-3.5 py-2.5 rounded-lg border border-[#E7DEC9] bg-[#F5EFE1] text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:border-[#1B4D3E] min-h-[44px]"
                />
                <button
                  type="submit"
                  disabled={sending || !draft.trim()}
                  aria-label="Send message"
                  className="inline-flex items-center justify-center px-3.5 py-2.5 rounded-lg bg-[#1B4D3E] text-white hover:bg-[#143B2F] disabled:opacity-50 transition-colors min-h-[44px] min-w-[44px] cursor-pointer"
                >
                  <Send className="w-4 h-4" aria-hidden="true" />
                </button>
              </form>
            </motion.div>
          </>
        ) : null}
      </AnimatePresence>
    </>
  );
}
