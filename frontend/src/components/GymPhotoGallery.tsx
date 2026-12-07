import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  ChevronLeft,
  ChevronRight,
  Maximize2,
  X,
  ExternalLink,
  MapPin,
  Upload,
  Dumbbell,
  Camera,
  Sparkles,
} from 'lucide-react';
import {
  type GymPhotoItem,
  resolveGymPhotoUrl,
  buildResponsiveSrcSet,
  buildGoogleMapsFallbackUrl,
  formatPhotoCategoryLabel,
  getStaticAiFallbackAsset,
} from '../utils/mediaUrl';

interface GymPhotoGalleryProps {
  gymId: string;
  gymName: string;
  gymAddress?: string;
  gymCity?: string;
  photos: GymPhotoItem[];
  googleMapsUri?: string | null;
  googlePlaceId?: string | null;
  websiteUrl?: string | null;
  isOwnerOrAdmin?: boolean;
  onManagePhotosClick?: () => void;
  compactModalOnly?: boolean;
  initialOpenIndex?: number | null;
  onCloseModal?: () => void;
}

export const GymPhotoGallery: React.FC<GymPhotoGalleryProps> = ({
  gymName,
  gymAddress,
  gymCity,
  photos,
  googleMapsUri,
  googlePlaceId,
  websiteUrl,
  isOwnerOrAdmin = false,
  onManagePhotosClick,
  compactModalOnly = false,
  initialOpenIndex = null,
  onCloseModal,
}) => {
  const validPhotos = (photos || []).filter((p) => Boolean(resolveGymPhotoUrl(p.url)));
  const mapsUrl = buildGoogleMapsFallbackUrl({
    name: gymName,
    address: gymAddress,
    city: gymCity,
    googleMapsUri,
    googlePlaceId,
  });

  const [activeCategory, setActiveCategory] = useState<string>('ALL');
  const [currentIndex, setCurrentIndex] = useState<number>(0);
  const [lightboxOpen, setLightboxOpen] = useState<boolean>(initialOpenIndex !== null);

  useEffect(() => {
    if (initialOpenIndex !== null && initialOpenIndex >= 0) {
      setCurrentIndex(Math.min(initialOpenIndex, Math.max(0, validPhotos.length - 1)));
      setLightboxOpen(true);
    }
  }, [initialOpenIndex, validPhotos.length]);

  const categories = ['ALL', ...Array.from(new Set(validPhotos.map((p) => p.category).filter(Boolean)))];

  const filteredPhotos =
    activeCategory === 'ALL'
      ? validPhotos
      : validPhotos.filter((p) => p.category === activeCategory);

  const safeIndex = filteredPhotos.length > 0 ? Math.min(currentIndex, filteredPhotos.length - 1) : 0;
  const currentPhoto = filteredPhotos[safeIndex] || null;
  const isAiPreviewSet = validPhotos.length > 0 && validPhotos.every((p) => p.sourceType === 'AI_GENERATED');

  const handleImgFallback = (e: React.SyntheticEvent<HTMLImageElement>, photo: GymPhotoItem | null) => {
    const img = e.currentTarget;
    if (img.dataset.fallbackApplied === '1') return;
    if (photo?.sourceType === 'AI_GENERATED') {
      img.dataset.fallbackApplied = '1';
      img.src = getStaticAiFallbackAsset(photo.category);
    }
  };

  const goPrev = useCallback(() => {
    if (filteredPhotos.length <= 1) return;
    setCurrentIndex((prev) => (prev - 1 + filteredPhotos.length) % filteredPhotos.length);
  }, [filteredPhotos.length]);

  const goNext = useCallback(() => {
    if (filteredPhotos.length <= 1) return;
    setCurrentIndex((prev) => (prev + 1) % filteredPhotos.length);
  }, [filteredPhotos.length]);

  const handleCloseLightbox = useCallback(() => {
    setLightboxOpen(false);
    if (onCloseModal) onCloseModal();
  }, [onCloseModal]);

  useEffect(() => {
    if (!lightboxOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleCloseLightbox();
      else if (e.key === 'ArrowLeft') goPrev();
      else if (e.key === 'ArrowRight') goNext();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [lightboxOpen, goPrev, goNext, handleCloseLightbox]);

  const renderAttributionLine = (photo: GymPhotoItem | null) => {
    if (!photo) return null;
    const attributions = photo.authorAttributions || [];
    const primaryAttr = attributions[0];
    const displayAuthor = primaryAttr?.displayName || photo.attributionName;
    const authorUri = primaryAttr?.uri || photo.attributionUri;
    const sourceMapsLink = photo.googleMapsUri || mapsUrl;

    return (
      <div className="gallery-attribution-bar">
        <div className="attribution-source-text">
          <span className={`source-pill ${photo.sourceType === 'AI_GENERATED' ? 'ai-pill' : ''}`}>
            {photo.sourceLabel || 'Verified Source'}
          </span>
          {displayAuthor && (
            <span className="author-credit">
              {photo.sourceType === 'AI_GENERATED' ? '' : 'Photo by '}
              {authorUri ? (
                <a href={authorUri} target="_blank" rel="noopener noreferrer">
                  {displayAuthor}
                </a>
              ) : (
                <strong>{displayAuthor}</strong>
              )}
            </span>
          )}
          {photo.caption && <span className="photo-caption-text">• {photo.caption}</span>}
        </div>
        <div className="attribution-links">
          <a
            href={sourceMapsLink}
            target="_blank"
            rel="noopener noreferrer"
            className="maps-source-link"
          >
            <MapPin size={13} aria-hidden="true" /> Google Maps Source <ExternalLink size={12} aria-hidden="true" />
          </a>
          {websiteUrl && (
            <a
              href={websiteUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="maps-source-link"
            >
              Official Website <ExternalLink size={12} aria-hidden="true" />
            </a>
          )}
        </div>
      </div>
    );
  };

  if (compactModalOnly) {
    if (!lightboxOpen) return null;
    return (
      <div
        className="gallery-lightbox-backdrop"
        role="dialog"
        aria-modal="true"
        aria-label={`${gymName} photo gallery`}
        onClick={handleCloseLightbox}
      >
        <div className="gallery-lightbox-card glass-panel" onClick={(e) => e.stopPropagation()}>
          <div className="lightbox-topbar">
            <div>
              <h3>{gymName} — Real Photos ({filteredPhotos.length})</h3>
            </div>
            <button
              type="button"
              onClick={handleCloseLightbox}
              className="lightbox-close-btn"
              aria-label="Close photo gallery"
            >
              <X size={20} />
            </button>
          </div>

          {filteredPhotos.length === 0 ? (
            <div className="neutral-photo-fallback" style={{ padding: '3rem 1.5rem' }}>
              <Dumbbell size={44} className="text-primary" aria-hidden="true" />
              <h4>Photos not available</h4>
              <p>Real photographs have not been published for {gymName} yet.</p>
              <div className="fallback-action-row">
                <a href={mapsUrl} target="_blank" rel="noopener noreferrer" className="glow-btn">
                  View on Google Maps <ExternalLink size={14} />
                </a>
                <Link to="/dashboard/owner" className="btn-secondary">
                  <Upload size={14} /> Owner Photo Upload
                </Link>
              </div>
            </div>
          ) : (
            <>
              <div className="lightbox-stage">
                <img
                  src={resolveGymPhotoUrl(currentPhoto?.url, 1200) || ''}
                  srcSet={buildResponsiveSrcSet(currentPhoto?.url, [640, 960, 1280])}
                  sizes="(max-width: 768px) 95vw, 960px"
                  alt={`${gymName} - ${formatPhotoCategoryLabel(currentPhoto?.category)}`}
                  className="lightbox-main-img"
                  decoding="async"
                  onError={(e) => handleImgFallback(e, currentPhoto)}
                />
                {filteredPhotos.length > 1 && (
                  <>
                    <button type="button" onClick={goPrev} className="carousel-arrow left" aria-label="Previous photograph">
                      <ChevronLeft size={24} />
                    </button>
                    <button type="button" onClick={goNext} className="carousel-arrow right" aria-label="Next photograph">
                      <ChevronRight size={24} />
                    </button>
                  </>
                )}
                <span className="carousel-counter-pill">
                  {safeIndex + 1} / {filteredPhotos.length}
                </span>
              </div>
              {renderAttributionLine(currentPhoto)}
              {filteredPhotos.length > 1 && (
                <div className="gallery-thumbs-strip">
                  {filteredPhotos.map((pic, idx) => (
                    <button
                      type="button"
                      key={pic.id}
                      onClick={() => setCurrentIndex(idx)}
                      className={`gallery-thumb-btn ${idx === safeIndex ? 'active' : ''}`}
                      aria-label={`View photo ${idx + 1}`}
                    >
                      <img src={resolveGymPhotoUrl(pic.thumbnailUrl || pic.url, 160) || ''} alt="" loading="lazy" decoding="async" />
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
        <GalleryStyles />
      </div>
    );
  }

  return (
    <section id="gallery" className="details-card-panel glass-panel gym-gallery-section" aria-label={`${gymName} Photograph Gallery`}>
      <div className="flex-header-row">
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', flexWrap: 'wrap' }}>
          <h2>Photo Gallery</h2>
          {validPhotos.length > 0 && (
            <span className={`photo-total-badge ${isAiPreviewSet ? 'ai-preview-badge' : ''}`}>
              {isAiPreviewSet ? <Sparkles size={13} aria-hidden="true" /> : <Camera size={13} aria-hidden="true" />}
              {validPhotos.length} {isAiPreviewSet ? 'AI Generated Preview Photos' : `Real ${validPhotos.length === 1 ? 'Photo' : 'Photos'}`}
            </span>
          )}
        </div>

        {categories.length > 2 && (
          <div className="category-tabs" role="tablist" aria-label="Filter gym photos by section">
            {categories.map((cat) => (
              <button
                type="button"
                key={cat}
                onClick={() => {
                  setActiveCategory(cat);
                  setCurrentIndex(0);
                }}
                className={`tab-btn ${activeCategory === cat ? 'active' : ''}`}
              >
                {cat === 'ALL' ? 'ALL' : formatPhotoCategoryLabel(cat)}
              </button>
            ))}
          </div>
        )}
      </div>

      {filteredPhotos.length === 0 ? (
        <div className="neutral-photo-fallback" role="status">
          <div className="neutral-emblem-circle">
            <Dumbbell size={36} className="text-primary" aria-hidden="true" />
          </div>
          <h3>Photos not available</h3>
          <p>
            No verified photographs are currently available for <strong>{gymName}</strong>.
            Check the official Google Maps listing or upload photos if you manage this gym.
          </p>
          <div className="fallback-action-row">
            <a
              href={mapsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="glow-btn fallback-action-btn"
            >
              <MapPin size={15} aria-hidden="true" /> View Google Maps Listing <ExternalLink size={14} aria-hidden="true" />
            </a>
            {isOwnerOrAdmin ? (
              <button
                type="button"
                onClick={onManagePhotosClick}
                className="btn-secondary fallback-action-btn"
              >
                <Upload size={15} aria-hidden="true" /> Upload Gym Photographs
              </button>
            ) : (
              <Link to="/dashboard/owner" className="btn-secondary fallback-action-btn">
                <Upload size={15} aria-hidden="true" /> Owner? Upload Your Photos
              </Link>
            )}
          </div>
        </div>
      ) : (
        <div className="carousel-container">
          {/* Primary Carousel Stage */}
          <div className="carousel-main-stage">
            <img
              src={resolveGymPhotoUrl(currentPhoto?.url, 960) || ''}
              srcSet={buildResponsiveSrcSet(currentPhoto?.url, [480, 760, 1080])}
              sizes="(max-width: 768px) 100vw, 760px"
              alt={`${gymName} - ${formatPhotoCategoryLabel(currentPhoto?.category)}`}
              className="carousel-stage-img"
              decoding="async"
              fetchPriority="high"
              onClick={() => setLightboxOpen(true)}
              onError={(e) => handleImgFallback(e, currentPhoto)}
            />

            <span className="carousel-category-badge">
              {formatPhotoCategoryLabel(currentPhoto?.category)}
            </span>

            <button
              type="button"
              onClick={() => setLightboxOpen(true)}
              className="carousel-expand-btn"
              aria-label="Open photograph in larger view"
            >
              <Maximize2 size={15} aria-hidden="true" /> Larger View
            </button>

            {filteredPhotos.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={goPrev}
                  className="carousel-arrow left"
                  aria-label="Previous photograph"
                >
                  <ChevronLeft size={22} />
                </button>
                <button
                  type="button"
                  onClick={goNext}
                  className="carousel-arrow right"
                  aria-label="Next photograph"
                >
                  <ChevronRight size={22} />
                </button>
              </>
            )}

            <span className="carousel-counter-pill">
              {safeIndex + 1} / {filteredPhotos.length}
            </span>
          </div>

          {/* Required Author Attribution & Google Maps Source */}
          {renderAttributionLine(currentPhoto)}

          {/* Thumbnails Grid / Strip */}
          {filteredPhotos.length > 1 && (
            <div className="gallery-thumbs-strip" aria-label="Gym photograph thumbnails">
              {filteredPhotos.map((pic, idx) => (
                <button
                  type="button"
                  key={pic.id}
                  onClick={() => setCurrentIndex(idx)}
                  className={`gallery-thumb-btn ${idx === safeIndex ? 'active' : ''}`}
                  aria-label={`Select ${formatPhotoCategoryLabel(pic.category)} photo ${idx + 1}`}
                  aria-pressed={idx === safeIndex}
                >
                  <img
                    src={resolveGymPhotoUrl(pic.thumbnailUrl || pic.url) || ''}
                    alt={`${gymName} thumbnail ${idx + 1}`}
                    loading="lazy"
                    decoding="async"
                    onError={(e) => handleImgFallback(e, pic)}
                  />
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Lightbox Modal for Larger View */}
      {lightboxOpen && currentPhoto && (
        <div
          className="gallery-lightbox-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={`${gymName} enlarged photograph view`}
          onClick={handleCloseLightbox}
        >
          <div className="gallery-lightbox-card glass-panel" onClick={(e) => e.stopPropagation()}>
            <div className="lightbox-topbar">
              <div>
                <h3>{gymName} — {formatPhotoCategoryLabel(currentPhoto.category)}</h3>
              </div>
              <button
                type="button"
                onClick={handleCloseLightbox}
                className="lightbox-close-btn"
                aria-label="Close enlarged view"
              >
                <X size={20} />
              </button>
            </div>

            <div className="lightbox-stage">
              <img
                src={resolveGymPhotoUrl(currentPhoto.url) || ''}
                alt={`${gymName} enlarged ${formatPhotoCategoryLabel(currentPhoto.category)}`}
                className="lightbox-main-img"
                onError={(e) => handleImgFallback(e, currentPhoto)}
              />
              {filteredPhotos.length > 1 && (
                <>
                  <button type="button" onClick={goPrev} className="carousel-arrow left" aria-label="Previous photograph">
                    <ChevronLeft size={26} />
                  </button>
                  <button type="button" onClick={goNext} className="carousel-arrow right" aria-label="Next photograph">
                    <ChevronRight size={26} />
                  </button>
                </>
              )}
              <span className="carousel-counter-pill">
                {safeIndex + 1} / {filteredPhotos.length}
              </span>
            </div>

            {renderAttributionLine(currentPhoto)}
          </div>
        </div>
      )}

      <GalleryStyles />
    </section>
  );
};

const GalleryStyles: React.FC = () => (
  <style>{`
    .photo-total-badge {
      display: inline-flex;
      align-items: center;
      gap: 0.35rem;
      font-size: 0.75rem;
      font-weight: 700;
      color: var(--primary-color);
      background: rgba(0, 255, 204, 0.1);
      border: 1px solid rgba(0, 255, 204, 0.25);
      padding: 0.25rem 0.65rem;
      border-radius: 9999px;
    }

    .photo-total-badge.ai-preview-badge {
      color: #ffb703;
      background: rgba(255, 183, 3, 0.12);
      border-color: rgba(255, 183, 3, 0.32);
    }

    .source-pill.ai-pill {
      background: rgba(255, 183, 3, 0.14);
      color: #ffb703;
      border: 1px solid rgba(255, 183, 3, 0.3);
    }

    .neutral-photo-fallback {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      text-align: center;
      padding: 2.75rem 1.5rem;
      border-radius: 14px;
      border: 1px dashed rgba(0, 255, 204, 0.28);
      background: radial-gradient(circle at top, rgba(0, 255, 204, 0.06), rgba(11, 13, 16, 0.85));
      gap: 0.75rem;
    }

    .neutral-emblem-circle {
      width: 68px;
      height: 68px;
      border-radius: 50%;
      background: rgba(0, 255, 204, 0.1);
      border: 1px solid rgba(0, 255, 204, 0.25);
      display: flex;
      align-items: center;
      justify-content: center;
    }

    .neutral-photo-fallback h3,
    .neutral-photo-fallback h4 {
      margin: 0;
      font-size: 1.15rem;
      color: var(--text-primary);
    }

    .neutral-photo-fallback p {
      margin: 0;
      max-width: 480px;
      font-size: 0.88rem;
      color: var(--text-secondary);
      line-height: 1.5;
    }

    .fallback-action-row {
      display: flex;
      gap: 0.75rem;
      flex-wrap: wrap;
      justify-content: center;
      margin-top: 0.5rem;
    }

    .fallback-action-btn {
      display: inline-flex;
      align-items: center;
      gap: 0.4rem;
      font-size: 0.84rem;
      padding: 0.55rem 1.05rem;
      text-decoration: none;
    }

    .carousel-container {
      display: flex;
      flex-direction: column;
      gap: 0.85rem;
    }

    .carousel-main-stage {
      position: relative;
      width: 100%;
      height: 390px;
      border-radius: 12px;
      overflow: hidden;
      background: #090b10;
      border: 1px solid var(--border-color);
    }

    .carousel-stage-img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
      cursor: zoom-in;
      transition: transform 0.35s ease;
    }

    .carousel-stage-img:hover {
      transform: scale(1.015);
    }

    .carousel-category-badge {
      position: absolute;
      top: 12px;
      left: 12px;
      background: rgba(11, 13, 16, 0.82);
      color: var(--primary-color);
      border: 1px solid rgba(0, 255, 204, 0.3);
      font-size: 0.72rem;
      font-weight: 700;
      padding: 0.25rem 0.65rem;
      border-radius: 6px;
      backdrop-filter: blur(6px);
    }

    .carousel-expand-btn {
      position: absolute;
      top: 12px;
      right: 12px;
      background: rgba(11, 13, 16, 0.84);
      color: #fff;
      border: 1px solid rgba(255, 255, 255, 0.18);
      font-size: 0.74rem;
      font-weight: 600;
      padding: 0.35rem 0.7rem;
      border-radius: 8px;
      display: inline-flex;
      align-items: center;
      gap: 0.35rem;
      cursor: pointer;
      backdrop-filter: blur(6px);
    }

    .carousel-expand-btn:hover {
      border-color: var(--primary-color);
      color: var(--primary-color);
    }

    .carousel-arrow {
      position: absolute;
      top: 50%;
      transform: translateY(-50%);
      width: 40px;
      height: 40px;
      border-radius: 50%;
      background: rgba(11, 13, 16, 0.78);
      border: 1px solid rgba(255, 255, 255, 0.2);
      color: #fff;
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      z-index: 2;
      transition: all 0.2s ease;
    }

    .carousel-arrow:hover {
      background: var(--primary-color);
      color: #0b0d10;
      border-color: var(--primary-color);
    }

    .carousel-arrow.left { left: 12px; }
    .carousel-arrow.right { right: 12px; }

    .carousel-counter-pill {
      position: absolute;
      bottom: 12px;
      right: 12px;
      background: rgba(11, 13, 16, 0.82);
      color: #fff;
      font-size: 0.75rem;
      font-weight: 700;
      padding: 0.25rem 0.65rem;
      border-radius: 9999px;
      border: 1px solid rgba(255, 255, 255, 0.14);
    }

    .gallery-attribution-bar {
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 0.6rem;
      padding: 0.65rem 0.9rem;
      border-radius: 10px;
      background: rgba(255, 255, 255, 0.03);
      border: 1px solid var(--border-color);
      font-size: 0.78rem;
    }

    .attribution-source-text {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 0.5rem;
      color: var(--text-secondary);
    }

    .source-pill {
      background: rgba(0, 255, 204, 0.12);
      color: var(--primary-color);
      font-weight: 700;
      padding: 0.15rem 0.5rem;
      border-radius: 4px;
      font-size: 0.7rem;
    }

    .author-credit a {
      color: #fff;
      text-decoration: underline;
    }

    .attribution-links {
      display: flex;
      gap: 0.85rem;
      flex-wrap: wrap;
    }

    .maps-source-link {
      display: inline-flex;
      align-items: center;
      gap: 0.3rem;
      color: var(--primary-color);
      text-decoration: none;
      font-weight: 600;
    }

    .maps-source-link:hover {
      text-decoration: underline;
    }

    .gallery-thumbs-strip {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(92px, 1fr));
      gap: 0.65rem;
    }

    .gallery-thumb-btn {
      padding: 0;
      border: 2px solid transparent;
      border-radius: 8px;
      overflow: hidden;
      height: 68px;
      cursor: pointer;
      background: #0b0d10;
      opacity: 0.72;
      transition: all 0.2s ease;
    }

    .gallery-thumb-btn.active,
    .gallery-thumb-btn:hover {
      opacity: 1;
      border-color: var(--primary-color);
    }

    .gallery-thumb-btn img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
    }

    .gallery-lightbox-backdrop {
      position: fixed;
      inset: 0;
      z-index: 2500;
      background: rgba(5, 7, 10, 0.88);
      backdrop-filter: blur(8px);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 1rem;
    }

    .gallery-lightbox-card {
      width: 100%;
      max-width: 920px;
      padding: 1.25rem;
      border-radius: 16px;
      display: flex;
      flex-direction: column;
      gap: 0.85rem;
      border: 1px solid rgba(0, 255, 204, 0.25);
    }

    .lightbox-topbar {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 1rem;
    }

    .lightbox-topbar h3 {
      margin: 0;
      font-size: 1.05rem;
      color: #fff;
    }

    .lightbox-close-btn {
      width: 34px;
      height: 34px;
      border-radius: 8px;
      background: rgba(255, 255, 255, 0.08);
      color: #fff;
      border: 1px solid var(--border-color);
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
    }

    .lightbox-stage {
      position: relative;
      width: 100%;
      height: min(65vh, 520px);
      background: #05070a;
      border-radius: 10px;
      overflow: hidden;
      display: flex;
      align-items: center;
      justify-content: center;
    }

    .lightbox-main-img {
      max-width: 100%;
      max-height: 100%;
      object-fit: contain;
    }

    @media (max-width: 768px) {
      .carousel-main-stage {
        height: 250px;
      }

      .gallery-thumbs-strip {
        grid-template-columns: repeat(5, minmax(56px, 1fr));
      }

      .gallery-thumb-btn {
        height: 52px;
      }
    }
  `}</style>
);
