import React from 'react';
import { createPortal } from 'react-dom';
interface CenteredDragCloneProps {
  draggableProps: any;
  dragHandleProps?: any;
  innerRef?: any;
  style: any;
  zoom?: number;
  /** snapshot.isDropAnimating; when omitted it is read from dnd's drop z-index. */
  isDropAnimating?: boolean;
  children: React.ReactNode;
}
// @hello-pangea/dnd gives the dropping clone this z-index (5000 while dragging).
const DND_DROP_Z_INDEX = 4500;
const CenteredDragClone: React.FC<CenteredDragCloneProps> = ({
  draggableProps,
  dragHandleProps,
  innerRef,
  style,
  zoom = 1,
  isDropAnimating,
  children,
}) => {
  if (!style || typeof document === 'undefined') {
    return (
      <div ref={innerRef} {...draggableProps} {...dragHandleProps} style={{ pointerEvents: 'none' }}>
        {children}
      </div>
    );
  }
  const z = zoom && zoom !== 1 ? zoom : 1;
  const s: any = { ...style };
  if (z !== 1 && s.transform) {
    s.transform = `${s.transform} scale(${z})`;
    s.transformOrigin = '0 0';
  }
  s.pointerEvents = 'none';
  // Drop instantly instead of gliding for ~330ms. During that glide the list
  // underneath re-lays out (drop hints and completed targets unmount, the
  // optimistic move lands), so the card flew to a stale spot and then jumped.
  // dnd still needs a transitionend to finish, hence 0.001s rather than 0.
  const dropping = isDropAnimating ?? style.zIndex === DND_DROP_Z_INDEX;
  if (dropping) s.transitionDuration = '0.001s';
  s.zIndex = s.zIndex ?? 5000;
  // dnd positions the clone with position:fixed + viewport coordinates, which keeps
  // the exact grabbed point under the cursor. Portal to body so ancestor transforms
  // (board zoom/pan) can't offset it. dnd includes explicit width/height in style,
  // so the clone keeps the grabbed row's dimensions.
  return createPortal(
    <div ref={innerRef} {...draggableProps} {...dragHandleProps} style={s}>
      {children}
    </div>,
    document.body
  );
};
export default CenteredDragClone;
