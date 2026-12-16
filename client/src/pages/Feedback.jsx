import React from 'react';
import { PageHeader } from '../components/PageHeader';
import { FeedbackSection } from '../components/FeedbackSection';

export const Feedback = () => (
  <>
    <PageHeader
      eyebrow="Client Stories"
      title="Client Feedback"
      subtitle="Read real reviews from couples and families or share your own experience."
    />
    <div className="py-12">
      <FeedbackSection />
    </div>
  </>
);
