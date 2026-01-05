import { autoUpdate, computePosition, flip, offset, shift } from '@floating-ui/dom';
import { Fragment } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';

interface TooltipProps {
  content: string;
  children: preact.ComponentChildren;
}

export function Tooltip({ content, children }: TooltipProps) {
  const [isOpen, setIsOpen] = useState(false);
  const referenceRef = useRef<HTMLElement>(null);
  const floatingRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen || !referenceRef.current || !floatingRef.current) return;

    const cleanup = autoUpdate(referenceRef.current, floatingRef.current, () => {
      computePosition(referenceRef.current!, floatingRef.current!, {
        placement: 'top',
        middleware: [offset(8), flip(), shift({ padding: 10 })],
      }).then(({ x, y }) => {
        Object.assign(floatingRef.current!.style, {
          left: `${x}px`,
          top: `${y}px`,
        });
      });
    });

    return cleanup;
  }, [isOpen]);

  return (
    <Fragment>
      <span
        ref={referenceRef}
        class='info-icon'
        onMouseEnter={() => setIsOpen(true)}
        onMouseLeave={() => setIsOpen(false)}
      >
        {children}
      </span>

      {isOpen && (
        <div
          ref={floatingRef}
          class='gm-tooltip'
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            width: 'max-content',
            maxWidth: '200px',
            zIndex: 10000,
          }}
        >
          {content}
        </div>
      )}
    </Fragment>
  );
}
