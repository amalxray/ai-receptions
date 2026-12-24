import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ChatInterface from '@/components/chat/ChatInterface';
import ChatInterfaceV2 from '@/components/chat/ChatInterfaceV2';

const clinicDisplayName = 'عيادة حلا لجراحة وطب الاسنان';

describe('chat clinic display name', () => {
  beforeEach(() => {
    vi.stubGlobal('React', React);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('uses the public clinic name in the legacy chat', () => {
    const markup = renderToStaticMarkup(<ChatInterface clinicDisplayName={clinicDisplayName} />);

    expect(markup).toContain(clinicDisplayName);
    expect(markup).not.toContain('hala-clinic');
  });

  it('uses the public clinic name in V2 chat', () => {
    const markup = renderToStaticMarkup(<ChatInterfaceV2 clinicDisplayName={clinicDisplayName} />);

    expect(markup).toContain(clinicDisplayName);
    expect(markup).not.toContain('hala-clinic');
  });
});
