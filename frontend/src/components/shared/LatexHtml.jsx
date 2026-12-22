import { useMemo } from 'react';
import katex from 'katex';
import 'katex/dist/katex.min.css';

/**
 * Hiển thị nội dung đề đã được đổi sang LaTeX ($...$).
 * Giữ nguyên thẻ <img>, <br> của đề; chỉ render phần nằm trong dấu $.
 */
export function LatexHtml({ html = '', className = '' }) {
  const content = useMemo(() => {
    return String(html || '')
      .split(/(\$[^$\n]+\$)/g)
      .map((part) => {
        if (part.length > 2 && part.startsWith('$') && part.endsWith('$')) {
          try {
            return katex.renderToString(part.slice(1, -1), {
              throwOnError: false,
              displayMode: false,
              strict: false,
              trust: false,
            });
          } catch {
            return part;
          }
        }
        return part;
      })
      .join('');
  }, [html]);

  return <span className={className} dangerouslySetInnerHTML={{ __html: content }} />;
}

export default LatexHtml;
