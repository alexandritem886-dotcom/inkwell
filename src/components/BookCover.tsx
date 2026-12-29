import type { CoverTheme } from '../types';
import { cx } from './ui';

export function BookCover({
  title,
  author,
  cover,
  size = 'md',
  className,
}: {
  title: string;
  author?: string;
  cover: CoverTheme;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}) {
  return (
    <div className={cx('book-cover', `cover-${cover}`, `book-cover-${size}`, className)} aria-hidden="true">
      <div className="book-cover-spine" />
      <div className="book-cover-frame">
        <span className="book-cover-mark">IW</span>
        <span className="book-cover-rule" />
        <span className="book-cover-title">{title || 'Untitled'}</span>
        {author && size !== 'xs' ? <span className="book-cover-author">{author}</span> : null}
      </div>
    </div>
  );
}
