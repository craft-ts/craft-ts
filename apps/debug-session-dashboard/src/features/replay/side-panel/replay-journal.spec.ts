import { CraftTestBed } from '@craft-ts/core/testing';
import { expect, inject, it, vi } from 'vitest';
import { openDashboard } from '../../../../test/dashboard-page';

it('resumes with an agent just before an event picked in the journal', async () => {
  const sessionId = inject('archivedSessionId');
  const { element, shown, visible, click } = await openDashboard(
    `/sessions/${sessionId}`,
  );
  await shown('detail-page');
  await click('rail-journal');
  // Every event, not only the errors.
  const showAll = await vi.waitFor(() => {
    const control = element.querySelector<HTMLElement>('#journal-all');
    expect(control).not.toBeNull();
    return control!;
  });
  showAll.click();
  await vi.waitFor(() => {
    CraftTestBed.tick();
    expect(
      element.querySelector('#journal-all')?.getAttribute('aria-checked'),
    ).toBe('true');
  });

  const [row] = await vi.waitFor(() => {
    CraftTestBed.tick();
    const buttons = (
      visible('resume-from-event') as HTMLButtonElement[]
    ).filter((button) => !button.disabled);
    expect(buttons.length).toBeGreaterThan(1);
    return buttons.slice(1);
  });
  expect(row!.getAttribute('aria-label')).toBe('Reprendre avant cet événement');
  row!.click();
  CraftTestBed.tick();

  // The dialog of « Reprendre ici », pinned to that event.
  const [moment] = await shown(
    'resume-moment',
    'Reprise juste avant l’événement',
  );
  const beforeSequence = Number(
    /l’événement (\d+)/.exec(moment!.textContent ?? '')?.[1],
  );
  expect(Number.isInteger(beforeSequence)).toBe(true);

  const intent = element.querySelector<HTMLTextAreaElement>(
    'textarea[data-craft-name="resumeIntent"]',
  )!;
  intent.value = 'Voir ce que montre la page juste avant';
  intent.dispatchEvent(new Event('input', { bubbles: true }));
  CraftTestBed.tick();
  const confirm = await vi.waitFor(() => {
    const [button] = visible('confirm-resume') as HTMLButtonElement[];
    expect(button?.disabled).toBe(false);
    return button!;
  });
  confirm.click();
  CraftTestBed.tick();

  await vi.waitFor(async () => {
    const response = await fetch(
      `${inject('archiveUrl')}/sessions/resume-requests`,
    );
    const body = (await response.json()) as {
      requests: {
        sessionId: string;
        beforeSequence?: number;
        intent?: string;
      }[];
    };
    expect(
      body.requests.find(
        (request) =>
          request.intent === 'Voir ce que montre la page juste avant',
      ),
    ).toMatchObject({ sessionId, beforeSequence });
  });
});
