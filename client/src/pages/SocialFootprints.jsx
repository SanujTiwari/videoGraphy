import React from 'react';
import { PageHeader } from '../components/PageHeader';
import { SocialFootprintsSection } from '../components/SocialFootprintsSection';

export const SocialFootprints = () => (
  <>
    <PageHeader
      eyebrow="Behind The Lens"
      title="Social Footprints"
      subtitle="Watch all our published wedding reels, films, and social highlights."
    />
    <div className="py-12">
      <SocialFootprintsSection />
    </div>
  </>
);
