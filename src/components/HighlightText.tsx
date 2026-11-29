import React from 'react';
import { splitTextByHighlightTerms } from '../utils/searchHighlight';

interface HighlightTextProps {
  text: string;
  terms?: string[];
  markClassName?: string;
  trackHit?: boolean;
}

export const HighlightText: React.FC<HighlightTextProps> = ({
  text,
  terms,
  markClassName = 'linen-search-hit',
  trackHit = false,
}) => {
  if (!text) return null;
  if (!terms || terms.length === 0) {
    return <>{text}</>;
  }

  const segments = splitTextByHighlightTerms(text, terms);
  if (segments.length === 1 && !segments[0].highlighted) {
    return <>{text}</>;
  }

  return (
    <>
      {segments.map((seg, idx) =>
        seg.highlighted ? (
          <mark
            key={idx}
            data-search-hit={trackHit ? 'true' : undefined}
            className={markClassName}
          >
            {seg.text}
          </mark>
        ) : (
          <React.Fragment key={idx}>{seg.text}</React.Fragment>
        )
      )}
    </>
  );
};
