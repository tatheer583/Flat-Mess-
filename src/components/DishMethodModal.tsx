import { useEffect, useState } from 'react';
import {
  Check,
  ChefHat,
  Clock,
  Copy,
  Pencil,
  Plus,
  RotateCcw,
  ShoppingBasket,
  Trash2,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { copyTextToClipboard } from '../lib/clipboard';
import { resolveDishImageUrl } from '../lib/dishImages';
import {
  formatMethodForWhatsApp,
  getDefaultMethodForDish,
  resolveDishMethod,
} from '../lib/recipes';
import type {
  DayKey,
  DayMenu,
  DishCookingMethod,
  DishIngredient,
} from '../lib/types';
import { DishImage } from './DishImage';

interface DishMethodModalProps {
  dayMenu: DayMenu | null;
  cookName?: string | null;
  canEdit?: boolean;
  onClose: () => void;
  onSaveMethod: (dayKey: DayKey, method: DishCookingMethod) => Promise<void> | void;
}

const INGREDIENT_CATEGORIES: Array<NonNullable<DishIngredient['category']>> = [
  'Fresh Produce',
  'Pantry & Grains',
  'Meat & Dairy',
  'Spices & Oil',
];

export function DishMethodModal({
  dayMenu,
  cookName,
  canEdit = true,
  onClose,
  onSaveMethod,
}: DishMethodModalProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [checkedIds, setCheckedIds] = useState<Record<string, boolean>>({});
  const [copiedRecipe, setCopiedRecipe] = useState(false);
  const [copiedMissing, setCopiedMissing] = useState(false);
  const [saving, setSaving] = useState(false);

  // Draft edit states
  const [draftPrep, setDraftPrep] = useState('');
  const [draftCook, setDraftCook] = useState('');
  const [draftDifficulty, setDraftDifficulty] = useState<'Easy' | 'Medium'>('Easy');
  const [draftServings, setDraftServings] = useState('');
  const [draftTips, setDraftTips] = useState('');
  const [draftIngredients, setDraftIngredients] = useState<DishIngredient[]>([]);
  const [draftSteps, setDraftSteps] = useState<string[]>([]);
  const [editError, setEditError] = useState<string | null>(null);

  const dishTitle = dayMenu
    ? dayMenu.dinner && dayMenu.dinner !== 'Not set'
      ? dayMenu.dinner
      : dayMenu.lunch
    : '';
  const resolvedMethod = dayMenu ? resolveDishMethod(dayMenu) : null;
  const resolvedImage = dayMenu ? resolveDishImageUrl(dayMenu) : '';

  useEffect(() => {
    if (!dayMenu) {
      setIsEditing(false);
      setCheckedIds({});
      setEditError(null);
      return;
    }
    const method = resolveDishMethod(dayMenu);
    setIsEditing(false);
    setCheckedIds({});
    setEditError(null);
    setDraftPrep(method.prepTime);
    setDraftCook(method.cookTime);
    setDraftDifficulty(method.difficulty);
    setDraftServings(method.servingsNote);
    setDraftTips(method.cookTips ?? '');
    setDraftIngredients(method.ingredients.map((i) => ({ ...i })));
    setDraftSteps([...method.steps]);
  }, [dayMenu]);

  useEffect(() => {
    if (!dayMenu) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [dayMenu, onClose]);

  const toggleIngredientCheck = (id: string) => {
    setCheckedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleCopyFullRecipe = async () => {
    if (!dayMenu || !resolvedMethod) return;
    const text = formatMethodForWhatsApp({
      dishTitle,
      weekdayName: dayMenu.label,
      method: resolvedMethod,
    });
    await copyTextToClipboard(text);
    setCopiedRecipe(true);
    window.setTimeout(() => setCopiedRecipe(false), 2200);
  };

  const handleCopyNeededProducts = async () => {
    if (!dayMenu || !resolvedMethod) return;
    const needed = resolvedMethod.ingredients.filter((ing) => !checkedIds[ing.id]);
    const list = (needed.length > 0 ? needed : resolvedMethod.ingredients)
      .map((ing) => `• ${ing.item} — ${ing.quantity}`)
      .join('\n');
    const text = `*Required Products for ${dishTitle} (${dayMenu.label}):*\n${list}`;
    await copyTextToClipboard(text);
    setCopiedMissing(true);
    window.setTimeout(() => setCopiedMissing(false), 2200);
  };

  const handleStartEdit = () => {
    if (!resolvedMethod) return;
    setDraftPrep(resolvedMethod.prepTime);
    setDraftCook(resolvedMethod.cookTime);
    setDraftDifficulty(resolvedMethod.difficulty);
    setDraftServings(resolvedMethod.servingsNote);
    setDraftTips(resolvedMethod.cookTips ?? '');
    setDraftIngredients(resolvedMethod.ingredients.map((i) => ({ ...i })));
    setDraftSteps([...resolvedMethod.steps]);
    setEditError(null);
    setIsEditing(true);
  };

  const handleResetDefaultRecipe = () => {
    if (!dayMenu) return;
    const def = getDefaultMethodForDish(dishTitle, dayMenu.day);
    setDraftPrep(def.prepTime);
    setDraftCook(def.cookTime);
    setDraftDifficulty(def.difficulty);
    setDraftServings(def.servingsNote);
    setDraftTips(def.cookTips ?? '');
    setDraftIngredients(def.ingredients.map((i) => ({ ...i })));
    setDraftSteps([...def.steps]);
    setEditError(null);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dayMenu) return;
    const cleanedIngredients = draftIngredients
      .map((ing, idx) => ({
        id: ing.id || `ing-${Date.now()}-${idx}`,
        item: ing.item.trim(),
        quantity: ing.quantity.trim() || 'As needed',
        category: ing.category ?? 'Fresh Produce',
      }))
      .filter((ing) => ing.item.length > 0);

    const cleanedSteps = draftSteps.map((s) => s.trim()).filter((s) => s.length > 0);

    if (cleanedIngredients.length === 0) {
      setEditError('Add at least 1 required product or ingredient.');
      return;
    }
    if (cleanedSteps.length === 0) {
      setEditError('Add at least 1 cooking step.');
      return;
    }

    setEditError(null);
    setSaving(true);
    try {
      const updatedMethod: DishCookingMethod = {
        prepTime: draftPrep.trim() || '15 mins',
        cookTime: draftCook.trim() || '30 mins',
        difficulty: draftDifficulty,
        servingsNote: draftServings.trim() || 'Scaled for flatmates',
        ingredients: cleanedIngredients,
        steps: cleanedSteps,
        cookTips: draftTips.trim() || undefined,
      };
      await onSaveMethod(dayMenu.day, updatedMethod);
      setIsEditing(false);
    } catch (err) {
      setEditError(
        err instanceof Error ? err.message : 'Failed to save cooking method.',
      );
    } finally {
      setSaving(false);
    }
  };

  const readyCount = resolvedMethod
    ? resolvedMethod.ingredients.filter((i) => Boolean(checkedIds[i.id])).length
    : 0;

  return (
    <AnimatePresence>
      {dayMenu && resolvedMethod ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-labelledby="dish-method-modal-title"
        >
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.14 }}
            onClick={onClose}
            className="fixed inset-0 bg-stone-900/45 backdrop-blur-xs"
            aria-hidden="true"
          />

          {/* Modal Panel */}
          <motion.div
            initial={{ opacity: 0, scale: 0.98, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.98, y: 6 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            className="relative z-10 w-full max-w-3xl max-h-[90dvh] bg-[#FFFDF9] border border-[#E7DEC9] rounded-2xl shadow-xl flex flex-col overflow-hidden"
          >
            {/* Header */}
            <div className="px-5 sm:px-6 py-4 border-b border-[#E7DEC9] bg-[#F5EFE1]/65 flex items-start justify-between gap-4">
              <div className="flex items-start gap-4 min-w-0">
                <div className="w-20 h-16 sm:w-24 sm:h-[72px] rounded-xl overflow-hidden border border-[#E7DEC9] shrink-0 bg-[#F5EFE1]">
                  <DishImage
                    src={resolvedImage}
                    alt={`${dishTitle} photo`}
                    dishTitle={dishTitle}
                    compact
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5 text-xs text-stone-500">
                    <span className="font-medium text-stone-700">{dayMenu.label}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {dayMenu.lunch !== 'Off (Dinner only)' &&
                      dayMenu.lunch !== 'Not set'
                        ? 'Lunch & Dinner'
                        : 'Dinner'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>Cooking Method</span>
                    {cookName ? (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>Cook: {cookName}</span>
                      </>
                    ) : null}
                  </div>
                  <h2
                    id="dish-method-modal-title"
                    className="font-display text-xl sm:text-2xl font-bold text-stone-900"
                  >
                    {dishTitle}
                  </h2>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-stone-600">
                    <span className="inline-flex items-center gap-1 font-mono tabular-nums whitespace-nowrap">
                      <Clock className="w-3.5 h-3.5 text-[#1B4D3E]" aria-hidden="true" />
                      Prep {resolvedMethod.prepTime}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums whitespace-nowrap">
                      Cook {resolvedMethod.cookTime}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="whitespace-nowrap">{resolvedMethod.difficulty}</span>
                  </div>
                  <p className="text-xs text-stone-500">
                    {resolvedMethod.servingsNote}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={onClose}
                aria-label="Close cooking method"
                className="p-2 rounded-lg border border-[#E7DEC9] bg-[#FFFDF9] text-stone-600 hover:text-stone-900 hover:bg-[#F5EFE1] shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {/* Action Sub-bar */}
            {!isEditing ? (
              <div className="px-5 sm:px-6 py-2.5 border-b border-[#E7DEC9] bg-[#FFFDF9] flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs text-stone-500">
                  Check off items already in the flat kitchen before shopping
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopyFullRecipe}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E7DEC9] bg-[#FFFDF9] text-stone-800 text-xs font-medium hover:bg-[#F5EFE1] whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {copiedRecipe ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[#1B4D3E]" aria-hidden="true" />
                        <span>Recipe copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5 text-[#1B4D3E]" aria-hidden="true" />
                        <span>Copy full method</span>
                      </>
                    )}
                  </button>

                  {canEdit ? (
                    <button
                      type="button"
                      onClick={handleStartEdit}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1B4D3E] text-white text-xs font-medium hover:bg-[#143B2F] whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Edit Method</span>
                    </button>
                  ) : null}
                </div>
              </div>
            ) : null}

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-6">
              {isEditing ? (
                <form id="dish-method-edit-form" onSubmit={handleSaveEdit} className="space-y-6">
                  {editError ? (
                    <div
                      role="alert"
                      className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800"
                    >
                      {editError}
                    </div>
                  ) : null}

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="space-y-1">
                      <label htmlFor="method-prep" className="block text-xs font-medium text-stone-700">
                        Prep time
                      </label>
                      <input
                        id="method-prep"
                        type="text"
                        value={draftPrep}
                        onChange={(e) => setDraftPrep(e.target.value)}
                        className="w-full rounded-lg border border-[#E7DEC9] bg-[#F5EFE1] px-3 py-1.5 text-sm text-stone-900 focus:outline-none focus:ring-2 focus:ring-[#1B4D3E]"
                      />
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="method-cook" className="block text-xs font-medium text-stone-700">
                        Cook time
                      </label>
                      <input
                        id="method-cook"
                        type="text"
                        value={draftCook}
                        onChange={(e) => setDraftCook(e.target.value)}
                        className="w-full rounded-lg border border-[#E7DEC9] bg-[#F5EFE1] px-3 py-1.5 text-sm text-stone-900 focus:outline-none focus:ring-2 focus:ring-[#1B4D3E]"
                      />
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="method-difficulty" className="block text-xs font-medium text-stone-700">
                        Difficulty
                      </label>
                      <select
                        id="method-difficulty"
                        value={draftDifficulty}
                        onChange={(e) =>
                          setDraftDifficulty(e.target.value === 'Medium' ? 'Medium' : 'Easy')
                        }
                        className="w-full rounded-lg border border-[#E7DEC9] bg-[#F5EFE1] px-3 py-1.5 text-sm text-stone-900 focus:outline-none focus:ring-2 focus:ring-[#1B4D3E]"
                      >
                        <option value="Easy">Easy</option>
                        <option value="Medium">Medium</option>
                      </select>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label htmlFor="method-servings" className="block text-xs font-medium text-stone-700">
                      Servings / Batch Note
                    </label>
                    <input
                      id="method-servings"
                      type="text"
                      value={draftServings}
                      onChange={(e) => setDraftServings(e.target.value)}
                      className="w-full rounded-lg border border-[#E7DEC9] bg-[#F5EFE1] px-3 py-1.5 text-sm text-stone-900 focus:outline-none focus:ring-2 focus:ring-[#1B4D3E]"
                    />
                  </div>

                  {/* Edit Ingredients */}
                  <div className="space-y-3 pt-2 border-t border-[#E7DEC9]">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold text-stone-900">
                        Required Products &amp; Quantities
                      </h3>
                      <button
                        type="button"
                        onClick={() =>
                          setDraftIngredients((prev) => [
                            ...prev,
                            {
                              id: `ing-${Date.now()}`,
                              item: '',
                              quantity: '',
                              category: 'Fresh Produce',
                            },
                          ])
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#E7DEC9] bg-[#FFFDF9] text-xs font-medium text-[#1B4D3E] hover:bg-[#F5EFE1] cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Add product</span>
                      </button>
                    </div>

                    <div className="space-y-2">
                      {draftIngredients.map((ing, idx) => (
                        <div key={ing.id || idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                          <input
                            type="text"
                            aria-label={`Product ${idx + 1} name`}
                            placeholder="Product (e.g. Onions)"
                            value={ing.item}
                            onChange={(e) =>
                              setDraftIngredients((prev) =>
                                prev.map((row, i) =>
                                  i === idx ? { ...row, item: e.target.value } : row,
                                ),
                              )
                            }
                            className="sm:col-span-5 rounded-lg border border-[#E7DEC9] bg-[#F5EFE1] px-2.5 py-1.5 text-sm text-stone-900 focus:outline-none focus:ring-2 focus:ring-[#1B4D3E]"
                          />
                          <input
                            type="text"
                            aria-label={`Product ${idx + 1} quantity`}
                            placeholder="Qty (e.g. 2 medium)"
                            value={ing.quantity}
                            onChange={(e) =>
                              setDraftIngredients((prev) =>
                                prev.map((row, i) =>
                                  i === idx ? { ...row, quantity: e.target.value } : row,
                                ),
                              )
                            }
                            className="sm:col-span-3 rounded-lg border border-[#E7DEC9] bg-[#F5EFE1] px-2.5 py-1.5 text-sm font-mono text-stone-900 focus:outline-none focus:ring-2 focus:ring-[#1B4D3E]"
                          />
                          <select
                            aria-label={`Product ${idx + 1} category`}
                            value={ing.category ?? 'Fresh Produce'}
                            onChange={(e) =>
                              setDraftIngredients((prev) =>
                                prev.map((row, i) =>
                                  i === idx
                                    ? {
                                        ...row,
                                        category: e.target.value as DishIngredient['category'],
                                      }
                                    : row,
                                ),
                              )
                            }
                            className="sm:col-span-3 rounded-lg border border-[#E7DEC9] bg-[#F5EFE1] px-2 py-1.5 text-xs text-stone-800 focus:outline-none focus:ring-2 focus:ring-[#1B4D3E]"
                          >
                            {INGREDIENT_CATEGORIES.map((cat) => (
                              <option key={cat} value={cat}>
                                {cat}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            onClick={() =>
                              setDraftIngredients((prev) => prev.filter((_, i) => i !== idx))
                            }
                            aria-label={`Remove product ${idx + 1}`}
                            className="sm:col-span-1 p-1.5 rounded-lg text-stone-500 hover:text-red-700 hover:bg-red-50 justify-self-end cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" aria-hidden="true" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Edit Cooking Steps */}
                  <div className="space-y-3 pt-2 border-t border-[#E7DEC9]">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold text-stone-900">
                        Step-by-Step Cooking Method
                      </h3>
                      <button
                        type="button"
                        onClick={() => setDraftSteps((prev) => [...prev, ''])}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#E7DEC9] bg-[#FFFDF9] text-xs font-medium text-[#1B4D3E] hover:bg-[#F5EFE1] cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Add step</span>
                      </button>
                    </div>

                    <div className="space-y-2.5">
                      {draftSteps.map((step, idx) => (
                        <div key={idx} className="flex items-start gap-2">
                          <span className="pt-2 text-xs font-mono tabular-nums text-stone-500 w-6 shrink-0">
                            {String(idx + 1).padStart(2, '0')}.
                          </span>
                          <textarea
                            rows={2}
                            aria-label={`Cooking step ${idx + 1}`}
                            value={step}
                            onChange={(e) =>
                              setDraftSteps((prev) =>
                                prev.map((s, i) => (i === idx ? e.target.value : s)),
                              )
                            }
                            className="flex-1 rounded-lg border border-[#E7DEC9] bg-[#F5EFE1] px-3 py-1.5 text-sm text-stone-900 focus:outline-none focus:ring-2 focus:ring-[#1B4D3E]"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setDraftSteps((prev) => prev.filter((_, i) => i !== idx))
                            }
                            aria-label={`Remove step ${idx + 1}`}
                            className="p-1.5 mt-1 rounded-lg text-stone-500 hover:text-red-700 hover:bg-red-50 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" aria-hidden="true" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Cook Tips */}
                  <div className="space-y-1 pt-2 border-t border-[#E7DEC9]">
                    <label htmlFor="method-tips" className="block text-xs font-medium text-stone-700">
                      Cook&apos;s Tip &amp; Kitchen Cleanup Note
                    </label>
                    <textarea
                      id="method-tips"
                      rows={2}
                      value={draftTips}
                      onChange={(e) => setDraftTips(e.target.value)}
                      className="w-full rounded-lg border border-[#E7DEC9] bg-[#F5EFE1] px-3 py-1.5 text-sm text-stone-900 focus:outline-none focus:ring-2 focus:ring-[#1B4D3E]"
                    />
                  </div>
                </form>
              ) : (
                <>
                  {/* Required Products Section */}
                  <section className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <ShoppingBasket
                          className="w-4 h-4 text-[#1B4D3E]"
                          aria-hidden="true"
                        />
                        <h3 className="text-base font-semibold text-stone-900">
                          Required Products &amp; Ingredients
                        </h3>
                      </div>
                      <div className="flex items-center gap-3 text-xs">
                        <span className="font-mono tabular-nums text-stone-600">
                          {readyCount} of {resolvedMethod.ingredients.length} ready
                        </span>
                        {readyCount > 0 ? (
                          <button
                            type="button"
                            onClick={() => setCheckedIds({})}
                            className="text-stone-500 hover:text-stone-900 underline cursor-pointer"
                          >
                            Clear checks
                          </button>
                        ) : null}
                        <button
                          type="button"
                          onClick={handleCopyNeededProducts}
                          className="text-[#1B4D3E] hover:underline font-medium cursor-pointer"
                        >
                          {copiedMissing
                            ? 'Shopping list copied'
                            : readyCount > 0 && readyCount < resolvedMethod.ingredients.length
                              ? 'Copy missing list'
                              : 'Copy product list'}
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {resolvedMethod.ingredients.map((ing) => {
                        const checked = Boolean(checkedIds[ing.id]);
                        return (
                          <label
                            key={ing.id}
                            className={`flex items-start gap-3 p-3 rounded-xl border transition-colors cursor-pointer ${
                              checked
                                ? 'bg-emerald-950/[0.04] border-[#1B4D3E]/35'
                                : 'bg-[#F5EFE1]/75 border-[#E7DEC9] hover:bg-[#F5EFE1]'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleIngredientCheck(ing.id)}
                              className="mt-0.5 h-4 w-4 rounded border-[#E7DEC9] text-[#1B4D3E] focus:ring-[#1B4D3E] accent-[#1B4D3E] shrink-0"
                            />
                            <div className="min-w-0 flex-1 space-y-0.5">
                              <div
                                className={`text-sm font-medium leading-snug ${
                                  checked
                                    ? 'line-through text-stone-400'
                                    : 'text-stone-900'
                                }`}
                              >
                                {ing.item}
                              </div>
                              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-xs">
                                <span className="text-stone-500 whitespace-nowrap shrink-0">
                                  {ing.category ?? 'Ingredient'}
                                </span>
                                <span className="font-mono tabular-nums font-semibold text-[#1B4D3E] text-right">
                                  {ing.quantity}
                                </span>
                              </div>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  </section>

                  {/* Complete Cooking Method Section */}
                  <section className="space-y-3 pt-4 border-t border-[#E7DEC9]">
                    <div className="flex items-center gap-2">
                      <ChefHat className="w-4 h-4 text-[#1B4D3E]" aria-hidden="true" />
                      <h3 className="text-base font-semibold text-stone-900">
                        Complete Cooking Method ({resolvedMethod.steps.length} Steps)
                      </h3>
                    </div>

                    <ol className="divide-y divide-[#E7DEC9] border border-[#E7DEC9] rounded-xl bg-[#FFFDF9] overflow-hidden">
                      {resolvedMethod.steps.map((step, index) => (
                        <li
                          key={index}
                          className="p-4 flex items-start gap-3.5 text-sm text-stone-800 leading-relaxed"
                        >
                          <span className="font-mono tabular-nums font-semibold text-[#1B4D3E] shrink-0 pt-0.5">
                            {String(index + 1).padStart(2, '0')}.
                          </span>
                          <span>{step}</span>
                        </li>
                      ))}
                    </ol>
                  </section>

                  {/* Cook Tips & Kitchen Duty Note */}
                  {resolvedMethod.cookTips ? (
                    <section className="p-4 rounded-xl bg-[#F5EFE1] border border-[#E7DEC9] space-y-1">
                      <h4 className="text-xs font-semibold text-stone-800">
                        Kitchen Tip &amp; Cleanup Duty
                      </h4>
                      <p className="text-xs text-stone-700 leading-relaxed">
                        {resolvedMethod.cookTips}
                      </p>
                    </section>
                  ) : null}
                </>
              )}
            </div>

            {/* Footer */}
            {isEditing ? (
              <div className="px-5 sm:px-6 py-3.5 border-t border-[#E7DEC9] bg-[#F5EFE1]/65 flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={handleResetDefaultRecipe}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#E7DEC9] bg-[#FFFDF9] text-stone-700 text-xs font-medium hover:bg-[#F5EFE1] cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Reset Default</span>
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIsEditing(false)}
                    className="px-3.5 py-2 rounded-lg border border-[#E7DEC9] bg-[#FFFDF9] text-stone-700 text-xs font-medium hover:bg-[#F5EFE1] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    form="dish-method-edit-form"
                    disabled={saving}
                    className="px-4 py-2 rounded-lg bg-[#1B4D3E] text-white text-xs font-medium hover:bg-[#143B2F] disabled:opacity-60 cursor-pointer"
                  >
                    {saving ? 'Saving...' : 'Save Method'}
                  </button>
                </div>
              </div>
            ) : null}
          </motion.div>
        </div>
      ) : null}
    </AnimatePresence>
  );
}
