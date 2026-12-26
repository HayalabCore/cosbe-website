'use client';

import dynamic from 'next/dynamic';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import {
  SLUG_CONFLICT_ERROR,
  isArticleMutationFailure,
} from '@/lib/article-mutation-result';
import {
  createEmptyBlock,
  normalizeSlugInput,
  sanitizeSlug,
} from '@/lib/article-utils';
import {
  resolveArticleTitle,
  resolveBlocksForLocale,
} from '@/lib/article-locale';
import {
  normalizeBlocksForEditor,
  stripHtmlForMetrics,
} from '@/lib/sanitize-article-html';
import { createArticleAction, updateArticleAction } from '@/actions/articles';
import { translateArticleEnAction } from '@/actions/block-translation';
import {
  articleHasTranslatableContent,
  blockSnippet,
  hasSameSource,
  mergeTranslations,
  snippet,
} from '@/lib/block-translation-utils';
import type {
  Article,
  ArticleSEO,
  ArticleStatus,
  CaseStudyMeta,
  ContentBlock,
  ContentCategory,
  ParagraphBlock,
} from '@/types';
import AdminBusyButton from '@/components/admin/AdminBusyButton';
import { AdminEditorSkeleton } from '@/components/admin/AdminSkeletons';
import { useAdminViewArticleLink } from '@/components/admin/AdminViewArticleContext';
import { usePermissions } from '@/components/admin/PermissionsContext';
import { articleDetailHref } from '@/lib/article-paths';
import {
  buildArticlePayload,
  DEFAULT_EDITOR_AUTHOR,
} from '@/lib/admin/build-article-payload';
import ArticleMetaLocaleFields from './ArticleMetaLocaleFields';
import PostMetaForm, { type PostMetaPatch } from './PostMetaForm';

const BlockEditor = dynamic(() => import('./BlockEditor'), {
  ssr: false,
  loading: () => <AdminEditorSkeleton aria-label="Loading post…" />,
});
const BlockRenderer = dynamic(
  () => import('@/components/article/BlockRenderer'),
  {
    ssr: false,
    loading: () => <AdminEditorSkeleton aria-label="Loading post…" />,
  }
);

type Tab = 'edit' | 'preview';

const emptyCaseStudyMeta: CaseStudyMeta = {
  aiModels: [],
};

/** Autosave runs this long after the last edit to any field or block. */
export const AUTOSAVE_DELAY_MS = 2_000;
/** While edits keep coming, a save still happens at least this often. */
export const AUTOSAVE_INTERVAL_MS = 10_000;

function wordCount(blocks: ContentBlock[]): number {
  return blocks.reduce((acc, b) => {
    if (b.type === 'paragraph') {
      const text = stripHtmlForMetrics((b as ParagraphBlock).content);
      return acc + (text ? text.split(/\s+/).filter(Boolean).length : 0);
    }
    if ('content' in b && typeof b.content === 'string') {
      return acc + b.content.split(/\s+/).filter(Boolean).length;
    }
    if ('items' in b && Array.isArray(b.items)) {
      return acc + b.items.join(' ').split(/\s+/).filter(Boolean).length;
    }
    return acc;
  }, 0);
}

function SaveIndicator({ saving, label }: { saving: boolean; label: string }) {
  if (!saving) return null;
  return (
    <span className="flex items-center gap-1.5 text-xs text-slate-400">
      <svg className="animate-spin w-3.5 h-3.5" fill="none" viewBox="0 0 24 24">
        <circle
          className="opacity-25"
          cx="12"
          cy="12"
          r="10"
          stroke="currentColor"
          strokeWidth="4"
        />
        <path
          className="opacity-75"
          fill="currentColor"
          d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"
        />
      </svg>
      {label}
    </span>
  );
}

/** Up to five lines, so the alert keeps its button on screen. */
function listParts(parts: string[]): string {
  const lines = parts.slice(0, 5).map((p) => `・${p}`);
  if (parts.length > 5) lines.push(`… (+${parts.length - 5})`);
  return lines.join('\n');
}

export default function PostEditor({
  initialArticle,
}: {
  initialArticle?: Article;
}) {
  const t = useTranslations('admin.editor');
  const te = useTranslations('admin.blockLocale');
  const { can } = usePermissions();
  const locale = useLocale();
  const { setViewArticleHref } = useAdminViewArticleLink();
  const router = useRouter();
  const isDirtyRef = useRef(false);
  /** When the oldest unsaved edit was made; caps how long saving can wait. */
  const dirtySinceRef = useRef<number | null>(null);
  /** Bumped to schedule another autosave for edits made during a save. */
  const [autosaveTick, setAutosaveTick] = useState(0);
  const autoSavingRef = useRef(false);
  const savingRef = useRef(false);
  const isEditing = Boolean(initialArticle);

  const [tab, setTab] = useState<Tab>('edit');
  const [savingKind, setSavingKind] = useState<'draft' | 'publish' | null>(
    null
  );
  const [autoSavingUi, setAutoSavingUi] = useState(false);
  const [saveNotice, setSaveNotice] = useState<
    'manual' | 'auto' | 'auto-error' | 'auto-error-slug' | null
  >(null);

  const [title, setTitle] = useState(initialArticle?.title ?? '');
  const [titleEn, setTitleEn] = useState(initialArticle?.titleEn ?? '');
  const [slug, setSlug] = useState(initialArticle?.slug ?? '');
  const [excerpt, setExcerpt] = useState(initialArticle?.excerpt ?? '');
  const [excerptEn, setExcerptEn] = useState(initialArticle?.excerptEn ?? '');
  const [featuredImage, setFeaturedImage] = useState(
    initialArticle?.featuredImage ?? ''
  );
  const [showFeaturedImage, setShowFeaturedImage] = useState(
    initialArticle?.showFeaturedImage ?? true
  );
  const sourceUrl = initialArticle?.sourceUrl ?? null;
  const [category, setCategory] = useState<ContentCategory>(
    initialArticle?.category ?? 'useful-info'
  );
  const [tags, setTags] = useState(initialArticle?.tags.join(', ') ?? '');
  const [status, setStatus] = useState<ArticleStatus>(
    initialArticle?.status ?? 'draft'
  );
  const [publishedAt, setPublishedAt] = useState<string | null>(
    initialArticle?.publishedAt ?? null
  );
  const [authorName, setAuthorName] = useState(
    initialArticle?.author.name ?? DEFAULT_EDITOR_AUTHOR.name
  );
  const [authorDesignation, setAuthorDesignation] = useState(
    initialArticle?.author.designation ?? DEFAULT_EDITOR_AUTHOR.designation
  );
  const [authorAvatarUrl, setAuthorAvatarUrl] = useState(
    initialArticle?.author.avatarUrl ?? ''
  );
  const authorAvatarDirtyRef = useRef(false);
  const [seo, setSeo] = useState<ArticleSEO>(initialArticle?.seo ?? {});
  const [caseStudy, setCaseStudy] = useState<CaseStudyMeta>(
    initialArticle?.caseStudy ?? emptyCaseStudyMeta
  );
  const [blocks, setBlocks] = useState<ContentBlock[]>(() => {
    if (!initialArticle?.blocks.length) {
      return [createEmptyBlock('heading'), createEmptyBlock('paragraph')];
    }
    return normalizeBlocksForEditor(initialArticle.blocks);
  });
  const [persistedId, setPersistedId] = useState<string | undefined>(
    initialArticle?.id
  );
  const persistedSlugRef = useRef(initialArticle?.slug ?? '');
  const [previewLocale, setPreviewLocale] = useState<'ja' | 'en'>('ja');
  const [articleLocaleViewTab, setArticleLocaleViewTab] = useState<
    'original' | 'english'
  >('original');
  const [localeViewKey, setLocaleViewKey] = useState(0);
  const [translatingArticle, setTranslatingArticle] = useState(false);
  /** The Japanese as it is now, for a translation that finishes later. */
  const latestSourceRef = useRef({ title, excerpt, blocks });
  useLayoutEffect(() => {
    latestSourceRef.current = { title, excerpt, blocks };
  }, [title, excerpt, blocks]);

  const applyArticleLocaleView = useCallback((tab: 'original' | 'english') => {
    setArticleLocaleViewTab(tab);
    setLocaleViewKey((k) => k + 1);
  }, []);

  // Sidebar "View site": deep-link to this article on the public site when published.
  useEffect(() => {
    if (status !== 'published') {
      setViewArticleHref(null);
      return;
    }
    const safeSlug =
      sanitizeSlug(slug) || persistedSlugRef.current || sanitizeSlug(title);
    if (!safeSlug) {
      setViewArticleHref(null);
      return;
    }
    const path = articleDetailHref(category, safeSlug);
    setViewArticleHref(`/${locale}${path}`);
    return () => setViewArticleHref(null);
  }, [status, slug, title, category, locale, setViewArticleHref]);

  function applyMeta(patch: PostMetaPatch) {
    isDirtyRef.current = true;
    if (patch.title !== undefined) setTitle(patch.title);
    if (patch.slug !== undefined) setSlug(normalizeSlugInput(patch.slug));
    if (patch.excerpt !== undefined) setExcerpt(patch.excerpt);
    if (patch.featuredImage !== undefined)
      setFeaturedImage(patch.featuredImage);
    if (patch.showFeaturedImage !== undefined)
      setShowFeaturedImage(patch.showFeaturedImage);
    if (patch.category !== undefined) setCategory(patch.category);
    if (patch.tags !== undefined) setTags(patch.tags);
    if (patch.status !== undefined) setStatus(patch.status);
    if (patch.authorName !== undefined) setAuthorName(patch.authorName);
    if (patch.authorDesignation !== undefined)
      setAuthorDesignation(patch.authorDesignation);
    if (patch.authorAvatarUrl !== undefined) {
      authorAvatarDirtyRef.current = true;
      setAuthorAvatarUrl(patch.authorAvatarUrl);
    }
    if (patch.seo !== undefined) setSeo(patch.seo);
    if ('publishedAt' in patch) setPublishedAt(patch.publishedAt ?? null);
    if (patch.caseStudy !== undefined) {
      setCaseStudy((prev) => ({ ...prev, ...patch.caseStudy }));
    }
  }

  async function handleTranslateArticle() {
    if (translatingArticle) return;
    if (!window.confirm(t('translateArticleConfirm'))) return;
    setTranslatingArticle(true);
    try {
      const result = await translateArticleEnAction({
        title,
        excerpt: excerpt || undefined,
        blocks,
      });

      const metaOk =
        Boolean(title.trim()) &&
        !result.errors.some((e) => e.blockId === '__meta__');
      if (!metaOk && !result.results.length && result.errors.length) {
        alert(te('translationFailed'));
        return;
      }

      // Editing goes on while this runs: only add English, and only to parts
      // whose Japanese is still what was translated.
      const now = latestSourceRef.current;
      const titleChanged = now.title !== title;
      const excerptChanged = now.excerpt !== excerpt;
      if (metaOk && !titleChanged) setTitleEn(result.titleEn);
      if (metaOk && !excerptChanged) setExcerptEn(result.excerptEn ?? '');
      setBlocks((cur) => mergeTranslations(cur, blocks, result.results));
      isDirtyRef.current = true;
      applyArticleLocaleView('english');

      const sentById = new Map(blocks.map((b) => [b.id, b]));
      const failed = result.errors.map(({ blockId }) => {
        const block = sentById.get(blockId);
        return block ? blockSnippet(block) : snippet(title);
      });
      const translatedIds = new Set(result.results.map((r) => r.blockId));
      const changed = now.blocks
        .filter((b) => {
          const sent = sentById.get(b.id);
          return sent && translatedIds.has(b.id) && !hasSameSource(b, sent);
        })
        .map((b) => blockSnippet(b) || blockSnippet(sentById.get(b.id)!));
      if (metaOk && excerptChanged)
        changed.unshift(snippet(now.excerpt) || snippet(excerpt));
      if (metaOk && titleChanged)
        changed.unshift(snippet(now.title) || snippet(title));

      const notices = [
        [t('translateArticlePartialError'), failed] as const,
        [t('translateArticleChanged'), changed] as const,
      ]
        .filter(([, parts]) => parts.length > 0)
        .map(([message, parts]) => `${message}\n\n${listParts(parts)}`);
      if (notices.length > 0) alert(notices.join('\n\n'));
    } catch (e) {
      console.error(e);
      alert(te('translationFailed'));
    } finally {
      setTranslatingArticle(false);
    }
  }

  const canTranslateArticle = articleHasTranslatableContent(title, blocks);

  function alertSaveFailure(resultOrError: unknown) {
    if (isArticleMutationFailure(resultOrError)) {
      if (resultOrError.error === SLUG_CONFLICT_ERROR) {
        alert(t('slugConflict'));
        return;
      }
      if (resultOrError.error.startsWith('Invalid article data')) {
        alert(resultOrError.error);
        return;
      }
      alert(t('saveFailed'));
      return;
    }
    console.error(resultOrError);
    alert(t('saveFailed'));
  }

  function applySavedSlug(sentSlug: string, savedSlug: string) {
    persistedSlugRef.current = savedSlug;
    setSlug((cur) => (cur === sentSlug ? savedSlug : cur));
  }

  const runAutoSave = useCallback(async () => {
    const id = persistedId;
    if (
      !id ||
      !isDirtyRef.current ||
      savingRef.current ||
      autoSavingRef.current
    ) {
      return;
    }
    autoSavingRef.current = true;
    dirtySinceRef.current = null;
    let failed = false;
    // Cleared now, not after the request: anything typed while it is in
    // flight marks the post dirty again and is picked up by the next save.
    isDirtyRef.current = false;
    setSaveNotice(null);
    setAutoSavingUi(true);
    const sentSlug = slug;
    try {
      const payload = buildArticlePayload({
        title,
        titleEn,
        slug,
        excerpt,
        excerptEn,
        featuredImage,
        showFeaturedImage,
        category,
        tagsStr: tags,
        status: status,
        authorName,
        authorDesignation,
        authorAvatarUrl,
        authorAvatarDirty: authorAvatarDirtyRef.current,
        seo,
        blocks,
        untitledFallback: t('untitled'),
        currentPublishedAt: publishedAt,
        currentSlug: persistedSlugRef.current,
        caseStudy,
      });
      const result = await updateArticleAction(id, payload);
      if (!result.ok) {
        failed = true;
        isDirtyRef.current = true;
        console.error('Autosave failed', result.error);
        setSaveNotice(
          result.error === SLUG_CONFLICT_ERROR
            ? 'auto-error-slug'
            : 'auto-error'
        );
        return;
      }
      applySavedSlug(sentSlug, result.slug);
      setSaveNotice('auto');
      setTimeout(() => setSaveNotice(null), 2000);
    } catch (e) {
      failed = true;
      isDirtyRef.current = true;
      console.error('Autosave failed', e);
      setSaveNotice('auto-error');
    } finally {
      autoSavingRef.current = false;
      setAutoSavingUi(false);
      // Edits made while this save was in flight get their own save. A
      // failure waits for the next edit instead of retrying in a loop.
      if (!failed && isDirtyRef.current) setAutosaveTick((n) => n + 1);
    }
  }, [
    persistedId,
    title,
    titleEn,
    slug,
    excerpt,
    excerptEn,
    featuredImage,
    showFeaturedImage,
    category,
    tags,
    status,
    publishedAt,
    authorName,
    authorDesignation,
    authorAvatarUrl,
    seo,
    blocks,
    caseStudy,
    t,
  ]);

  // Every edit changes runAutoSave (it closes over the post), so this effect
  // re-runs on each one: save shortly after the last edit, and at least every
  // AUTOSAVE_INTERVAL_MS while edits keep coming. Covers every field and
  // block, not only paragraphs (which also save when they lose focus).
  useEffect(() => {
    if (!persistedId || !isDirtyRef.current) return;
    dirtySinceRef.current ??= Date.now();
    const deadline = dirtySinceRef.current + AUTOSAVE_INTERVAL_MS;
    const wait = Math.max(
      0,
      Math.min(AUTOSAVE_DELAY_MS, deadline - Date.now())
    );
    const timer = window.setTimeout(() => void runAutoSave(), wait);
    return () => window.clearTimeout(timer);
  }, [persistedId, runAutoSave, autosaveTick]);

  // Leaving the tab or the page saves at once; closing with a save still
  // pending asks first.
  const runAutoSaveRef = useRef(runAutoSave);
  useLayoutEffect(() => {
    runAutoSaveRef.current = runAutoSave;
  }, [runAutoSave]);
  // Showing a finished translation removes the focused paragraph, and its blur
  // arrives before the render is done: saving right then would store the old
  // content and mark the new one as saved.
  const saveAfterBlur = useCallback(() => {
    window.setTimeout(() => void runAutoSaveRef.current());
  }, []);
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') void runAutoSaveRef.current();
    };
    const onUnload = (e: BeforeUnloadEvent) => {
      if (isDirtyRef.current || autoSavingRef.current || savingRef.current)
        e.preventDefault();
    };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('beforeunload', onUnload);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('beforeunload', onUnload);
    };
  }, []);

  async function save(publish: boolean) {
    savingRef.current = true;
    dirtySinceRef.current = null;
    let saved = false;
    setSavingKind(publish ? 'publish' : 'draft');
    setSaveNotice(null);
    try {
      const st: ArticleStatus = publish
        ? 'published'
        : status === 'published'
          ? 'draft'
          : status;
      const payload = buildArticlePayload({
        title,
        titleEn,
        slug,
        excerpt,
        excerptEn,
        featuredImage,
        showFeaturedImage,
        category,
        tagsStr: tags,
        status: st,
        authorName,
        authorDesignation,
        authorAvatarUrl,
        authorAvatarDirty: authorAvatarDirtyRef.current,
        seo,
        blocks,
        untitledFallback: t('untitled'),
        currentPublishedAt: publishedAt,
        currentSlug: persistedSlugRef.current,
        caseStudy,
      });
      const sentSlug = slug;
      isDirtyRef.current = false;
      if (persistedId) {
        const result = await updateArticleAction(persistedId, payload);
        if (!result.ok) {
          isDirtyRef.current = true;
          alertSaveFailure(result);
          return;
        }
        applySavedSlug(sentSlug, result.slug);
      } else {
        const result = await createArticleAction(payload, {
          autoSuffixSlug: !slug.trim(),
        });
        if (!result.ok) {
          isDirtyRef.current = true;
          alertSaveFailure(result);
          return;
        }
        setPersistedId(result.id);
        applySavedSlug(sentSlug, result.slug);
        router.replace(`/admin/posts/${result.id}`);
      }
      if (publish) {
        setStatus('published');
        // Sync the stamped timestamp back into state so subsequent saves preserve it.
        setPublishedAt(payload.publishedAt);
      } else if (st !== 'published') {
        setPublishedAt(null);
      }
      saved = true;
      setSaveNotice('manual');
      setTimeout(() => setSaveNotice(null), 2000);
      router.refresh();
    } catch (e) {
      isDirtyRef.current = true;
      alertSaveFailure(e);
    } finally {
      savingRef.current = false;
      setSavingKind(null);
      if (saved && isDirtyRef.current) setAutosaveTick((n) => n + 1);
    }
  }

  const words = wordCount(blocks);
  const readingMins = Math.max(1, Math.ceil(words / 200));
  const isPublished = status === 'published';
  const saveInFlight = savingKind !== null || autoSavingUi;
  const isSaveError =
    saveNotice === 'auto-error' || saveNotice === 'auto-error-slug';

  const previewLocaleStr = previewLocale;
  const previewTitle =
    resolveArticleTitle({ title, titleEn }, previewLocaleStr) || t('untitled');
  const previewBlocks = resolveBlocksForLocale(blocks, previewLocaleStr);

  return (
    <div className="flex flex-col min-h-screen min-w-0 w-full overflow-x-clip">
      {/* Sticky top bar — title truncates; actions stay pinned on the right */}
      <div className="sticky top-0 z-30 w-full min-w-0 bg-white border-b border-slate-200 shadow-sm">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 h-14 w-full min-w-0">
          <div className="flex items-center gap-3 min-w-0 overflow-hidden">
            <Link
              href="/admin/dashboard"
              className="flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-900 transition-colors flex-shrink-0"
            >
              <svg
                className="w-4 h-4"
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M15 19l-7-7 7-7"
                />
              </svg>
              <span className="hidden sm:inline">{t('allPosts')}</span>
            </Link>

            <div className="w-px h-5 bg-slate-200 flex-shrink-0" />

            <p className="min-w-0 truncate text-sm font-medium text-slate-700 hidden sm:block">
              {title || (isEditing ? t('editPost') : t('newPost'))}
            </p>
          </div>

          <div className="flex items-center gap-2 flex-shrink-0">
            <span
              className={`hidden xl:inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium flex-shrink-0 ${
                isPublished
                  ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                  : 'bg-amber-50 text-amber-700 ring-1 ring-amber-200'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${isPublished ? 'bg-emerald-500' : 'bg-amber-400'}`}
              />
              {isPublished
                ? t('statusPublished')
                : status === 'archived'
                  ? t('statusArchived')
                  : t('statusDraft')}
            </span>

            <div className="flex rounded-lg border border-slate-200 p-0.5 flex-shrink-0">
              <button
                type="button"
                onClick={() => setTab('edit')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                  tab === 'edit'
                    ? 'bg-slate-900 text-white shadow-sm'
                    : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                {t('tabEdit')}
              </button>
              <button
                type="button"
                onClick={() => setTab('preview')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                  tab === 'preview'
                    ? 'bg-slate-900 text-white shadow-sm'
                    : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                {t('tabPreview')}
              </button>
            </div>

            {tab === 'preview' && (
              <div className="hidden lg:flex rounded-lg border border-slate-200 p-0.5 flex-shrink-0">
                <button
                  type="button"
                  onClick={() => setPreviewLocale('ja')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                    previewLocale === 'ja'
                      ? 'bg-slate-900 text-white shadow-sm'
                      : 'text-slate-500 hover:text-slate-700'
                  }`}
                >
                  {t('previewOriginal')}
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewLocale('en')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                    previewLocale === 'en'
                      ? 'bg-slate-900 text-white shadow-sm'
                      : 'text-slate-500 hover:text-slate-700'
                  }`}
                >
                  {t('previewEnglish')}
                </button>
              </div>
            )}

            <SaveIndicator saving={autoSavingUi} label={t('saving')} />

            {saveNotice && !saveInFlight && (
              <span
                className={`${
                  isSaveError
                    ? 'flex text-amber-600'
                    : 'hidden xl:flex text-emerald-600'
                } items-center gap-1.5 text-xs flex-shrink-0`}
              >
                {saveNotice === 'auto-error-slug'
                  ? t('autosaveFailedSlug')
                  : saveNotice === 'auto-error'
                    ? t('autosaveFailed')
                    : t(saveNotice === 'auto' ? 'autoSaved' : 'saved')}
              </span>
            )}

            {(!isPublished || can('articles.publish')) && (
              <AdminBusyButton
                compact
                type="button"
                busy={savingKind === 'draft'}
                disabled={saveInFlight}
                idleLabel={t('saveDraft')}
                busyLabel={t('saving')}
                onClick={() => void save(false)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 transition-colors shadow-sm flex-shrink-0"
              />
            )}

            {(isPublished ||
              (can('articles.publish') &&
                (status !== 'archived' || can('articles.archive')))) && (
              <AdminBusyButton
                compact
                type="button"
                busy={savingKind === 'publish'}
                disabled={saveInFlight}
                idleLabel={isPublished ? t('update') : t('publish')}
                busyLabel={t('saving')}
                onClick={() => void save(true)}
                className="rounded-lg bg-primaryColor px-3 py-1.5 text-xs font-semibold text-white hover:bg-primaryHover disabled:opacity-50 transition-colors shadow-sm flex-shrink-0"
              />
            )}
          </div>
        </div>
      </div>

      {/* Body */}
      {tab === 'preview' ? (
        <div className="w-full min-w-0 px-4 md:px-6 py-6">
          <div className="rounded-xl border border-slate-200 bg-white shadow-sm p-6 md:p-8 min-w-0 overflow-x-clip">
            <h1 className="text-3xl font-bold text-slate-900 mb-6 break-words">
              {previewTitle}
            </h1>
            {previewBlocks.map((b) => (
              <BlockRenderer key={b.id} block={b} />
            ))}
          </div>
        </div>
      ) : (
        <div className="flex flex-1 flex-col xl:flex-row xl:items-start min-w-0">
          {/* Below xl the settings stack under the article instead of beside it. */}
          {/* Content area: the article on a reading-width sheet whose side
              padding holds the block gutter. */}
          <div className="flex-1 min-w-0 w-full px-3 md:px-6 py-6 lg:py-8">
            <div className="mx-auto w-full max-w-[56rem] rounded-2xl border border-slate-200 bg-white px-5 py-8 shadow-sm md:px-10 lg:px-16 lg:py-12">
              <ArticleMetaLocaleFields
                title={title}
                titleEn={titleEn}
                excerpt={excerpt}
                localeViewKey={localeViewKey}
                localeViewTab={articleLocaleViewTab}
                bulkTranslating={translatingArticle}
                onTitleChange={(value) => {
                  isDirtyRef.current = true;
                  setTitle(value);
                }}
                onTitleEnChange={(value) => {
                  isDirtyRef.current = true;
                  setTitleEn(value);
                }}
                onExcerptEnChange={(value) => {
                  isDirtyRef.current = true;
                  setExcerptEn(value);
                }}
              />

              <p className="-mt-3 mb-6 flex flex-wrap gap-x-4 gap-y-1 text-xs tabular-nums text-slate-400">
                <span>{t('words', { count: words })}</span>
                <span>{t('minRead', { count: readingMins })}</span>
                <span>{t('blocksLabel', { count: blocks.length })}</span>
              </p>

              <BlockEditor
                blocks={blocks}
                localeViewKey={localeViewKey}
                localeViewTab={articleLocaleViewTab}
                bulkTranslating={translatingArticle}
                onChange={(next) => {
                  isDirtyRef.current = true;
                  setBlocks(next);
                }}
                onParagraphBlur={saveAfterBlur}
              />
            </div>
          </div>

          {/* Settings sidebar */}
          <aside className="hidden xl:block w-72 flex-shrink-0 border-l border-slate-200 bg-white sticky top-14 h-[calc(100vh-56px)] overflow-y-auto">
            <PostMetaForm
              title={title}
              slug={slug}
              featuredImage={featuredImage}
              showFeaturedImage={showFeaturedImage}
              category={category}
              tags={tags}
              status={status}
              publishedAt={publishedAt}
              authorName={authorName}
              authorDesignation={authorDesignation}
              authorAvatarUrl={authorAvatarUrl}
              seo={seo}
              caseStudy={caseStudy}
              sourceUrl={sourceUrl}
              onChange={applyMeta}
              onTranslateArticle={() => void handleTranslateArticle()}
              translatingArticle={translatingArticle}
              canTranslateArticle={canTranslateArticle}
              articleLocaleTab={articleLocaleViewTab}
              onArticleLocaleTabChange={applyArticleLocaleView}
            />
          </aside>

          {/* Mobile: settings below blocks */}
          <div className="xl:hidden w-full px-3 md:px-6 pb-8">
            <div className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-sm">
              <PostMetaForm
                title={title}
                slug={slug}
                featuredImage={featuredImage}
                showFeaturedImage={showFeaturedImage}
                category={category}
                tags={tags}
                status={status}
                publishedAt={publishedAt}
                authorName={authorName}
                authorDesignation={authorDesignation}
                authorAvatarUrl={authorAvatarUrl}
                seo={seo}
                caseStudy={caseStudy}
                sourceUrl={sourceUrl}
                onChange={applyMeta}
                onTranslateArticle={() => void handleTranslateArticle()}
                translatingArticle={translatingArticle}
                canTranslateArticle={canTranslateArticle}
                articleLocaleTab={articleLocaleViewTab}
                onArticleLocaleTabChange={applyArticleLocaleView}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
