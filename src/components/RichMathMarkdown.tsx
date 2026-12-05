import React, { useMemo } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import 'katex/dist/katex.min.css';

interface RichMathMarkdownProps {
  content: string;
}

/**
 * Normalizes common LaTeX delimiters emitted by LLMs (\[ ... \] and \( ... \)) into
 * remark-math compatible $$ ... $$ and $...$ delimiters while leaving fenced and inline
 * code blocks untouched.
 */
export function normalizeLatexDelimiters(raw: string): string {
  // Split out fenced code blocks and inline code spans so we don't rewrite code examples.
  const segments = raw.split(/(```[\s\S]*?```|`[^`\n]+`)/g);
  return segments
    .map((segment, index) => {
      if (index % 2 === 1) return segment;
      return segment
        // Display math: \[ ... \] -> $$\n...\n$$
        .replace(/\\\[([\s\S]*?)\\\]/g, (_match, expr: string) => {
          const trimmed = expr.trim();
          return trimmed ? `\n\n$$\n${trimmed}\n$$\n\n` : '';
        })
        // Inline math: \( ... \) -> $...$ (trim inner padding so remark-math always matches)
        .replace(/\\\(([\s\S]*?)\\\)/g, (_match, expr: string) => {
          const trimmed = expr.trim();
          return trimmed ? `$${trimmed}$` : '';
        });
    })
    .join('');
}

export const RichMathMarkdown: React.FC<RichMathMarkdownProps> = ({ content }) => {
  const normalized = useMemo(() => normalizeLatexDelimiters(content), [content]);

  return (
    <div className="rich-markdown">
      <ReactMarkdown
        remarkPlugins={[remarkMath]}
        rehypePlugins={[[rehypeKatex, { throwOnError: false, strict: false }]]}
      >
        {normalized}
      </ReactMarkdown>
    </div>
  );
};
