import React from 'react';
import { PageHeader } from '../components/PageHeader';
import { AlbumsSection } from '../components/AlbumsSection';

export const Albums = () => (
  <>
    <PageHeader
      eyebrow="Digital Keepsakes"
      title="Wedding Albums"
      subtitle="Explore our handcrafted digital wedding albums and curated storybooks."
    />
    <div className="py-12">
      <AlbumsSection />
    </div>
  </>
);
