import { MdImageViewer } from './md';

interface PhotoViewerProps {
  image: string;
  visible: boolean;
  onClose: () => void;
}

/**
 * Full-size photo viewer backed by MdImageViewer.
 */
export function PhotoViewer({ image, visible, onClose }: PhotoViewerProps) {
  return <MdImageViewer image={image} visible={visible} onClose={onClose} />;
}
