import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import type { User } from '@supabase/supabase-js';
import {
  BookOpen,
  BookPlus,
  Check,
  ChevronDown,
  LoaderCircle,
  LogIn,
  LogOut,
  MessageCircle,
  Search,
  Send,
  Star,
  X,
} from 'lucide-react';
import { isSupabaseConfigured, supabase } from './lib/supabase';
import type { Database } from './lib/database.types';

type Review = Database['public']['Tables']['reviews']['Row'] & {
  books: Database['public']['Tables']['books']['Row'];
  comments: Database['public']['Tables']['comments']['Row'][];
};
type Comment = Database['public']['Tables']['comments']['Row'];
type SortOrder = 'recent' | 'highest';
const coverExtensions: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};
const maxCoverSize = 5 * 1024 * 1024;

function displayName(user: User) {
  const name = user.user_metadata.display_name;
  return typeof name === 'string' && name.trim()
    ? name.trim()
    : user.email?.split('@')[0] ?? 'Reader';
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase();
}

function timeAgo(value: string) {
  const days = Math.floor((Date.now() - new Date(value).getTime()) / 86_400_000);
  if (days < 1) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 30) return `${days} days ago`;
  if (days < 365) return `${Math.floor(days / 30)} months ago`;
  return `${Math.floor(days / 365)} years ago`;
}

function App() {
  const [user, setUser] = useState<User | null>(null);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<SortOrder>('recent');
  const [authOpen, setAuthOpen] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);

  const loadReviews = useCallback(async () => {
    if (!supabase) {
      setLoading(false);
      return;
    }

    setLoading(true);
    const { data, error: loadError } = await supabase
      .from('reviews')
      .select(
        'id, book_id, author_id, author_name, title, body, rating, created_at, books!reviews_book_id_fkey(*), comments!comments_review_id_fkey(*)',
      )
      .order('created_at', { ascending: false });

    if (loadError) {
      setError(loadError.message);
    } else {
      setReviews((data ?? []) as Review[]);
      setError('');
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }

    supabase.auth.getSession().then(({ data, error: sessionError }) => {
      if (sessionError) setError(sessionError.message);
      setUser(data.session?.user ?? null);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null);
    });
    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    void loadReviews();
  }, [loadReviews]);

  const visibleReviews = useMemo(() => {
    const query = search.trim().toLowerCase();
    const matching = reviews.filter((review) => {
      const book = review.books;
      return (
        !query ||
        [book.title, book.author, book.isbn, review.title, review.body]
          .filter(Boolean)
          .some((value) => value.toLowerCase().includes(query))
      );
    });
    if (sort === 'highest') {
      return matching.sort((a, b) => b.rating - a.rating);
    }
    return matching;
  }, [reviews, search, sort]);

  const averageRating = reviews.length
    ? (reviews.reduce((total, review) => total + review.rating, 0) / reviews.length).toFixed(1)
    : '—';

  async function handleSignOut() {
    if (!supabase) return;
    const { error: signOutError } = await supabase.auth.signOut();
    if (signOutError) setError(signOutError.message);
  }

  async function handleReviewSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !user) return;
    const form = new FormData(event.currentTarget);
    const isbn = String(form.get('isbn') ?? '').toUpperCase().replace(/[^0-9X]/g, '');
    const coverFileValue = form.get('cover_file');
    const coverFile = coverFileValue instanceof File && coverFileValue.size > 0 ? coverFileValue : null;
    if (coverFile && !coverExtensions[coverFile.type]) {
      setError('Choose a JPEG, PNG, or WebP image for the cover.');
      return;
    }
    if (coverFile && coverFile.size > maxCoverSize) {
      setError('Cover images must be 5 MB or smaller.');
      return;
    }

    setBusy(true);
    setError('');
    setNotice('');
    let coverUrl = String(form.get('cover_url') ?? '').trim() || null;
    let uploadedCoverPath: string | null = null;
    let existingBookId: string | null = null;
    let existingBookFound = false;
    let existingBookHasCover = false;

    if (coverFile) {
      const { data: existingBook, error: bookLookupError } = await supabase
        .from('books')
        .select('id, cover_url, created_by')
        .eq('isbn', isbn)
        .maybeSingle();

      if (bookLookupError) {
        setBusy(false);
        setError(bookLookupError.message);
        return;
      }

      if (existingBook) {
        existingBookFound = true;
        existingBookHasCover = Boolean(existingBook.cover_url);
        if (existingBook.cover_url) {
          coverUrl = existingBook.cover_url;
        } else if (existingBook.created_by === user.id) {
          existingBookId = existingBook.id;
        }
      }

      const canUploadCover = !existingBook || existingBookId !== null;
      if (canUploadCover) {
        const path = `${user.id}/${crypto.randomUUID()}.${coverExtensions[coverFile.type]}`;
        const { error: uploadError } = await supabase.storage
          .from('book-covers')
          .upload(path, coverFile, { contentType: coverFile.type, upsert: false });

        if (uploadError) {
          setBusy(false);
          setError(uploadError.message);
          return;
        }

        uploadedCoverPath = path;
        coverUrl = supabase.storage.from('book-covers').getPublicUrl(path).data.publicUrl;
      }
    }

    const { error: createError } = await supabase.rpc('create_book_review', {
      p_isbn: isbn,
      p_title: String(form.get('book_title') ?? '').trim(),
      p_author: String(form.get('author') ?? '').trim(),
      p_cover_url: coverUrl,
      p_description: String(form.get('description') ?? '').trim() || null,
      p_review_title: String(form.get('review_title') ?? '').trim(),
      p_review_body: String(form.get('review_body') ?? '').trim(),
      p_review_rating: Number(form.get('rating')),
    });
    if (createError) {
      if (uploadedCoverPath) {
        const { error: cleanupError } = await supabase.storage.from('book-covers').remove([uploadedCoverPath]);
        setError(
          cleanupError
            ? `${createError.message} The uploaded cover could not be removed: ${cleanupError.message}`
            : createError.message,
        );
      } else {
        setError(createError.message);
      }
      setBusy(false);
      return;
    }

    if (uploadedCoverPath && existingBookId) {
      const { data: updatedBook, error: updateCoverError } = await supabase
        .from('books')
        .update({ cover_url: coverUrl })
        .eq('id', existingBookId)
        .is('cover_url', null)
        .select('id')
        .maybeSingle();

      if (updateCoverError || !updatedBook) {
        const { error: cleanupError } = await supabase.storage.from('book-covers').remove([uploadedCoverPath]);
        const reason = updateCoverError?.message ?? 'The book cover was changed before this upload could be saved.';
        setError(
          cleanupError
            ? `Review published, but the cover could not be saved: ${reason} The uploaded file could not be removed: ${cleanupError.message}`
            : `Review published, but the cover could not be saved: ${reason}`,
        );
        setBusy(false);
        return;
      }
    }

    setBusy(false);
    setFormOpen(false);
    setNotice(
      existingBookFound
        ? existingBookHasCover
          ? 'Review published. The existing book cover was kept.'
          : existingBookId
            ? 'Review published and the existing book cover was added.'
            : 'Review published. This ISBN already exists without a cover, so the uploaded image was not used.'
        : 'Review published.',
    );
    await loadReviews();
  }

  async function handleCommentSubmit(event: FormEvent<HTMLFormElement>, reviewId: string) {
    event.preventDefault();
    if (!supabase || !user) return;
    const form = new FormData(event.currentTarget);
    const formElement = event.currentTarget;
    const body = String(form.get('comment') ?? '').trim();
    if (!body) return;
    setBusy(true);
    setError('');
    const { error: commentError } = await supabase.from('comments').insert({
      review_id: reviewId,
      author_id: user.id,
      author_name: displayName(user),
      body,
    });
    setBusy(false);
    if (commentError) {
      setError(commentError.message);
      return;
    }
    formElement.reset();
    await loadReviews();
  }

  async function handleEditSubmit(event: FormEvent<HTMLFormElement>, reviewId: string) {
    event.preventDefault();
    if (!supabase || !user) return;
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    const { error: editError } = await supabase
      .from('reviews')
      .update({
        title: String(form.get('review_title') ?? '').trim(),
        body: String(form.get('review_body') ?? '').trim(),
        rating: Number(form.get('rating')),
        author_name: displayName(user),
      })
      .eq('id', reviewId);
    setBusy(false);
    if (editError) {
      setError(editError.message);
      return;
    }
    setEditingId(null);
    setNotice('Review updated.');
    await loadReviews();
  }

  async function deleteReview(reviewId: string) {
    if (!supabase || !window.confirm('Delete this review and its comments?')) return;
    setBusy(true);
    setError('');
    const { error: deleteError } = await supabase.from('reviews').delete().eq('id', reviewId);
    setBusy(false);
    if (deleteError) {
      setError(deleteError.message);
      return;
    }
    setNotice('Review deleted.');
    await loadReviews();
  }

  async function deleteComment(commentId: string) {
    if (!supabase || !window.confirm('Delete this comment?')) return;
    setBusy(true);
    setError('');
    const { error: deleteError } = await supabase.from('comments').delete().eq('id', commentId);
    setBusy(false);
    if (deleteError) {
      setError(deleteError.message);
      return;
    }
    await loadReviews();
  }

  async function handleCommentEditSubmit(event: FormEvent<HTMLFormElement>, commentId: string) {
    event.preventDefault();
    if (!supabase || !user) return;
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    const { error: editError } = await supabase
      .from('comments')
      .update({ body: String(form.get('comment') ?? '').trim(), author_name: displayName(user) })
      .eq('id', commentId);
    setBusy(false);
    if (editError) {
      setError(editError.message);
      return;
    }
    setEditingCommentId(null);
    setNotice('Comment updated.');
    await loadReviews();
  }

  return (
    <div className="app-shell">
      <header className="site-header">
        <a className="brand" href="#" aria-label="Shire Books home">
          <span className="brand-mark"><BookOpen size={20} strokeWidth={2.2} /></span>
          <span>Shire Books</span>
        </a>
        <nav className="header-actions" aria-label="Account">
          {user ? (
            <>
              <span className="welcome-name">Hi, {displayName(user)}</span>
              <button className="button button-quiet" onClick={() => void handleSignOut()}>
                <LogOut size={16} /> Sign out
              </button>
            </>
          ) : (
            <button className="button button-quiet" onClick={() => setAuthOpen(true)} disabled={!isSupabaseConfigured}>
              <LogIn size={16} /> Sign in
            </button>
          )}
          <button
            className="button button-primary header-cta"
            onClick={() => (user ? setFormOpen(true) : setAuthOpen(true))}
            disabled={!isSupabaseConfigured}
          >
            <BookPlus size={17} /> Write a review
          </button>
        </nav>
      </header>

      <main>
        {!isSupabaseConfigured && (
          <section className="setup-notice" role="status">
            <span className="setup-icon"><BookOpen size={18} /></span>
            <div>
              <strong>Supabase is not configured.</strong>
              <p>Add <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code> to a local <code>.env</code> file. Setup steps are in README.</p>
            </div>
          </section>
        )}

        {formOpen && user && (
          <section className="composer-panel" aria-labelledby="composer-title">
            <div className="panel-heading">
              <div>
                <h2 id="composer-title">Add a book review</h2>
              </div>
              <button className="icon-button" onClick={() => setFormOpen(false)} aria-label="Close review form"><X size={19} /></button>
            </div>
            <form className="review-form" onSubmit={(event) => void handleReviewSubmit(event)}>
              <div className="form-grid">
                <label>Book title<input name="book_title" placeholder="The book's title" required maxLength={180} /></label>
                <label>Author<input name="author" placeholder="Who wrote it?" required maxLength={120} /></label>
                <label>ISBN<input name="isbn" placeholder="e.g. 9780743273565" required minLength={10} maxLength={17} /></label>
                <label>
                  Upload cover image <span className="optional">(optional)</span>
                  <input name="cover_file" type="file" accept="image/jpeg,image/png,image/webp" />
                  <span className="field-hint">JPEG, PNG, or WebP · up to 5 MB</span>
                </label>
                <label>
                  Or use an image URL <span className="optional">(optional)</span>
                  <input name="cover_url" type="url" placeholder="https://" />
                </label>
                <label className="full-width">About the book <span className="optional">(optional)</span><textarea name="description" rows={2} placeholder="A short description..." maxLength={1000} /></label>
              </div>
              <div className="form-divider" />
              <div className="form-grid">
                <label>Review title<input name="review_title" placeholder="Sum up your thoughts" required maxLength={120} /></label>
                <label>Your rating
                  <select name="rating" defaultValue="5">
                    {[5, 4, 3, 2, 1].map((rating) => <option key={rating} value={rating}>{rating} {rating === 1 ? 'star' : 'stars'}</option>)}
                  </select>
                </label>
                <label className="full-width">Your review<textarea name="review_body" rows={4} placeholder="What stayed with you after the last page?" required minLength={10} maxLength={4000} /></label>
              </div>
              <div className="form-footer">
                <p>Your review will be public to the Shire Books community.</p>
                <button className="button button-primary" type="submit" disabled={busy}>
                  {busy ? <LoaderCircle className="spinner" size={17} /> : <Send size={16} />}
                  Publish review
                </button>
              </div>
            </form>
          </section>
        )}

        <section className="community-section" id="community">
          <div className="section-topline">
            <h1>Book Reviews</h1>
            <div className="shelf-stats">
              <span><strong>{reviews.length}</strong> {reviews.length === 1 ? 'review' : 'reviews'}</span>
              <span className="stats-divider" />
              <span><Star size={15} fill="currentColor" /> <strong>{averageRating}</strong> average</span>
            </div>
          </div>
          <div className="feed-controls">
            <label className="search-field">
              <Search size={17} />
              <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search books, authors, reviews..." aria-label="Search books, authors, and reviews" />
              {search && <button className="search-clear" onClick={() => setSearch('')} aria-label="Clear search"><X size={15} /></button>}
            </label>
            <label className="sort-field">
              <span>Sort by</span>
              <select value={sort} onChange={(event) => setSort(event.target.value as SortOrder)} aria-label="Sort reviews">
                <option value="recent">Most recent</option>
                <option value="highest">Highest rated</option>
              </select>
              <ChevronDown size={15} aria-hidden="true" />
            </label>
          </div>

          {error && <div className="feedback feedback-error" role="alert">{error}<button onClick={() => setError('')} aria-label="Dismiss error"><X size={16} /></button></div>}
          {notice && <div className="feedback feedback-success" role="status"><Check size={16} />{notice}<button onClick={() => setNotice('')} aria-label="Dismiss message"><X size={16} /></button></div>}

          {loading ? (
            <div className="loading-state"><LoaderCircle className="spinner" size={24} /><span>Finding your next good read...</span></div>
          ) : visibleReviews.length ? (
            <div className="review-grid">
              {visibleReviews.map((review) => (
                <article className="review-card" key={review.id}>
                  <div className="book-details">
                    <div className="book-cover">
                      <BookOpen className="cover-placeholder" size={30} />
                      {review.books.cover_url && <img src={review.books.cover_url} alt={`Cover of ${review.books.title}`} onError={(event) => { event.currentTarget.style.display = 'none'; }} />}
                    </div>
                    <div className="book-meta">
                      <span className="book-label">THE BOOK</span>
                      <h3>{review.books.title}</h3>
                      <p>by {review.books.author}</p>
                      <span className="isbn">ISBN {review.books.isbn}</span>
                    </div>
                    <div className="rating-badge" aria-label={`${review.rating} out of 5 stars`}>
                      <Star size={14} fill="currentColor" /> {review.rating}
                    </div>
                  </div>
                  <div className="review-content">
                    <div className="review-byline">
                      <div className="reader-avatar">{initials(review.author_name)}</div>
                      <span><strong>{review.author_name}</strong><small>{timeAgo(review.created_at)}</small></span>
                      {user?.id === review.author_id && (
                        <div className="owner-actions">
                          <button className="text-action" onClick={() => setEditingId(editingId === review.id ? null : review.id)}>Edit</button>
                          <button className="text-action danger-action" onClick={() => void deleteReview(review.id)}>Delete</button>
                        </div>
                      )}
                    </div>
                    {editingId === review.id ? (
                      <form className="edit-form" onSubmit={(event) => void handleEditSubmit(event, review.id)}>
                        <input name="review_title" defaultValue={review.title} required maxLength={120} aria-label="Review title" />
                        <textarea name="review_body" defaultValue={review.body} required minLength={10} maxLength={4000} rows={4} aria-label="Review text" />
                        <div className="edit-actions">
                          <select name="rating" defaultValue={review.rating} aria-label="Rating">
                            {[5, 4, 3, 2, 1].map((rating) => <option key={rating} value={rating}>{rating} stars</option>)}
                          </select>
                          <button className="button button-primary button-small" disabled={busy}>Save changes</button>
                          <button className="text-action" type="button" onClick={() => setEditingId(null)}>Cancel</button>
                        </div>
                      </form>
                    ) : (
                      <>
                        <h4 className="review-title">{review.title}</h4>
                        <p className="review-body">{review.body}</p>
                      </>
                    )}
                    {review.books.description && <p className="book-description">{review.books.description}</p>}
                  </div>
                  <div className="comments-area">
                    <div className="comments-heading"><MessageCircle size={15} /><span>{review.comments.length} {review.comments.length === 1 ? 'thought' : 'thoughts'}</span></div>
                    {review.comments.map((comment: Comment) => (
                      <div className="comment-row" key={comment.id}>
                        <span className="comment-avatar">{initials(comment.author_name)}</span>
                        {editingCommentId === comment.id ? (
                          <form className="comment-edit-form" onSubmit={(event) => void handleCommentEditSubmit(event, comment.id)}>
                            <textarea name="comment" defaultValue={comment.body} rows={2} maxLength={1000} required aria-label="Edit your comment" />
                            <button type="submit" disabled={busy}>Save</button>
                            <button type="button" onClick={() => setEditingCommentId(null)}>Cancel</button>
                          </form>
                        ) : (
                          <>
                            <p><strong>{comment.author_name}</strong> {comment.body}</p>
                            {user?.id === comment.author_id && (
                              <span className="comment-actions">
                                <button className="comment-edit" onClick={() => setEditingCommentId(comment.id)}>Edit</button>
                                <button className="comment-delete" onClick={() => void deleteComment(comment.id)} aria-label="Delete your comment"><X size={14} /></button>
                              </span>
                            )}
                          </>
                        )}
                      </div>
                    ))}
                    {user ? (
                      <form className="comment-form" onSubmit={(event) => void handleCommentSubmit(event, review.id)}>
                        <input name="comment" placeholder="Add a thoughtful comment..." aria-label="Write a comment" maxLength={1000} required />
                        <button type="submit" aria-label="Post comment" disabled={busy}><Send size={15} /></button>
                      </form>
                    ) : (
                      <button className="comment-signin" onClick={() => setAuthOpen(true)} disabled={!isSupabaseConfigured}>Sign in to comment</button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="empty-state">
              <div className="empty-icon"><BookOpen size={28} /></div>
              <h3>{search ? 'No results found' : 'No reviews yet'}</h3>
              {search && <p>Try a different title, author, or ISBN.</p>}
              {!search && (
                <button className="button button-outline" onClick={() => (user ? setFormOpen(true) : setAuthOpen(true))} disabled={!isSupabaseConfigured}>
                  <BookPlus size={16} /> Add a review
                </button>
              )}
            </div>
          )}
        </section>
      </main>

      <footer className="site-footer">
        <a className="brand footer-brand" href="#"><span className="brand-mark"><BookOpen size={17} /></span><span>Shire Books</span></a>
        <a href="#">Back to top ↑</a>
      </footer>

      {authOpen && <AuthDialog onClose={() => setAuthOpen(false)} onError={setError} onNotice={setNotice} />}
    </div>
  );
}

function AuthDialog({
  onClose,
  onError,
  onNotice,
}: {
  onClose: () => void;
  onError: (message: string) => void;
  onNotice: (message: string) => void;
}) {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [busy, setBusy] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase) return;
    const form = new FormData(event.currentTarget);
    const email = String(form.get('email') ?? '').trim();
    const password = String(form.get('password') ?? '');
    setBusy(true);
    onError('');
    const result = mode === 'signup'
      ? await supabase.auth.signUp({
          email,
          password,
          options: {
            data: { display_name: String(form.get('display_name') ?? '').trim() },
            emailRedirectTo: new URL(import.meta.env.BASE_URL, window.location.origin).toString(),
          },
        })
      : await supabase.auth.signInWithPassword({ email, password });
    setBusy(false);
    if (result.error) {
      onError(result.error.message);
      return;
    }
    if (mode === 'signup' && !result.data.session) {
      onNotice('Account created. Check your email to confirm your address, then sign in.');
      onClose();
      return;
    }
    onNotice(mode === 'signup' ? 'Welcome to Shire Books!' : 'Welcome back!');
    onClose();
  }

  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="auth-dialog" role="dialog" aria-modal="true" aria-labelledby="auth-title">
        <button className="icon-button modal-close" onClick={onClose} aria-label="Close"><X size={19} /></button>
        <span className="auth-mark"><BookOpen size={23} /></span>
        <h2 id="auth-title">{mode === 'signup' ? 'Create account' : 'Sign in'}</h2>
        <form className="auth-form" onSubmit={(event) => void handleSubmit(event)}>
          {mode === 'signup' && <label>Your name<input name="display_name" placeholder="How should we call you?" required maxLength={60} autoComplete="nickname" /></label>}
          <label>Email address<input name="email" type="email" placeholder="you@example.com" required autoComplete="email" /></label>
          <label>Password<input name="password" type="password" placeholder="At least 8 characters" required minLength={8} autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} /></label>
          <button className="button button-primary auth-submit" type="submit" disabled={busy}>
            {busy ? <LoaderCircle className="spinner" size={17} /> : null}
            {mode === 'signup' ? 'Create account' : 'Sign in'}
          </button>
        </form>
        <p className="auth-switch">
          {mode === 'signup' ? 'Already have an account?' : 'Need an account?'}
          <button onClick={() => setMode(mode === 'signup' ? 'signin' : 'signup')}>
            {mode === 'signup' ? 'Sign in' : 'Create an account'}
          </button>
        </p>
      </section>
    </div>
  );
}

export default App;
