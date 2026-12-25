import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { App } from '../App';

function clickTab(name: 'Plan' | 'Today' | 'Study' | 'History' | 'Settings') {
  const nav = screen.getByRole('navigation', { name: /Primary Navigation/i });
  fireEvent.click(within(nav).getByRole('button', { name: new RegExp(`^${name}`, 'i') }));
}

describe('Study Hub, NCERT Chapters, PYQs & Doubts end-to-end flows', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('displays rationalized NCERT PCB chapters, toggles archived chapters, and checks off Physics & Chemistry PYQ years', () => {
    render(<App />);
    clickTab('Study');

    // Physics rationalized chapters visible by default
    expect(screen.getByText('Electric Charges and Fields')).toBeInTheDocument();
    expect(screen.queryByText('Communication Systems')).not.toBeInTheDocument();

    // Toggle Archived NCERT on -> older chapters appear
    fireEvent.click(screen.getByRole('button', { name: /Archived/i }));
    expect(screen.getByText('Communication Systems')).toBeInTheDocument();

    // Switch to Chemistry subject card -> check Solid State appears when Archived is on
    fireEvent.click(screen.getByRole('tab', { name: /Chemistry/i }));
    expect(screen.getByText('The Solid State')).toBeInTheDocument();
    expect(screen.getByText('Electrochemistry')).toBeInTheDocument();

    // Switch to Biology subject card
    fireEvent.click(screen.getByRole('tab', { name: /Biology/i }));
    expect(screen.getByText('Molecular Basis of Inheritance')).toBeInTheDocument();

    // Switch to PYQs sub-tab (Physics & Chemistry)
    fireEvent.click(screen.getByRole('tab', { name: /^PYQs$/i }));
    const unitsGroup = screen.getByRole('group', { name: /PYQ years for Units and Measurements/i });
    const btn2024 = within(unitsGroup).getByRole('button', { name: '2024' });
    expect(btn2024).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(btn2024);
    expect(btn2024).toHaveAttribute('aria-pressed', 'true');
  });

  it('auto-tags Learning brain dumps to NCERT chapters, updates holistic AI %, and saves brain-dump doubts', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      // 1st call: Brain dump analysis
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      completedActivities: [
                        {
                          title: 'Revised Ray Optics NCERT and solved prism numericals',
                          category: 'Learning',
                          matchedOpenTaskId: null,
                          subjectId: 'physics',
                          chapterId: 'phy-12-ray-optics',
                        },
                      ],
                      unfinishedTasks: [],
                      doubts: [
                        {
                          title: 'Lens maker sign convention confusion',
                          questionText: 'Sign of R2 for equiconvex lens in medium of higher refractive index',
                          subjectId: 'physics',
                          chapterId: 'phy-12-ray-optics',
                          pyqYear: 2021,
                        },
                      ],
                    }),
                  },
                ],
              },
            },
          ],
        }),
      } as unknown as Response)
      // 2nd call: Background holistic AI chapter coverage calculation
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      coveragePercent: 42,
                      aiSummary: 'NCERT concepts & prism numericals done; optical instruments & PYQs left.',
                    }),
                  },
                ],
              },
            },
          ],
        }),
      } as unknown as Response);

    render(<App />);

    // Add Gemini API key in Settings
    clickTab('Settings');
    fireEvent.change(screen.getByLabelText('API Key'), { target: { value: 'AIzaStudyKey' } });
    fireEvent.click(screen.getByRole('button', { name: /Save Gemini Settings/i }));

    // Submit brain dump on Today
    clickTab('Today');
    fireEvent.change(screen.getByPlaceholderText(/Dump what you got done today/i), {
      target: {
        value: 'Revised Ray Optics NCERT and solved prism numericals, still confused about lens maker sign convention 2021 pyq',
      },
    });
    fireEvent.click(screen.getByRole('button', { name: /Log with Gemini/i }));

    await waitFor(() => {
      expect(
        screen.getByText('Revised Ray Optics NCERT and solved prism numericals')
      ).toBeInTheDocument();
    });

    // Wait for background holistic chapter coverage call to resolve
    await waitFor(
      () => {
        expect(fetchSpy).toHaveBeenCalledTimes(2);
      },
      { timeout: 2500 }
    );

    // Open Study -> Chapters and verify Ray Optics shows 42%
    clickTab('Study');
    await waitFor(() => {
      expect(screen.getByText('42%')).toBeInTheDocument();
    });

    // Open Study -> Doubts and verify the captured doubt is organized under Ray Optics
    fireEvent.click(screen.getByRole('tab', { name: /^Doubts/i }));
    expect(screen.getByText('Lens maker sign convention confusion')).toBeInTheDocument();
    expect(screen.getByText('PYQ 2021')).toBeInTheDocument();
  });

  it('creates, reviews, explains with Gemini, and resolves a doubt in Study -> Doubts', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: 'Step 1: Recall Nernst equation E = E° - (0.059/n) log Q.',
                },
              ],
            },
          },
        ],
      }),
    } as unknown as Response);

    render(<App />);

    // Configure Gemini key
    clickTab('Settings');
    fireEvent.change(screen.getByLabelText('API Key'), { target: { value: 'AIzaDoubtKey' } });
    fireEvent.click(screen.getByRole('button', { name: /Save Gemini Settings/i }));

    // Go to Study -> Doubts -> New Doubt
    clickTab('Study');
    fireEvent.click(screen.getByRole('tab', { name: /^Doubts/i }));
    fireEvent.click(screen.getByRole('button', { name: /New Doubt/i }));

    // Select Chemistry subject and enter doubt details
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Chemistry' }));
    fireEvent.change(within(dialog).getByLabelText(/Short Title/i), {
      target: { value: 'Nernst equation sign doubt' },
    });
    fireEvent.change(within(dialog).getByLabelText(/Question \/ Doubt Text/i), {
      target: { value: 'When does E_cell increase with dilution?' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: /Save Doubt/i }));

    expect(screen.getByText('Nernst equation sign doubt')).toBeInTheDocument();

    // Open doubt detail sheet and ask Gemini to explain
    fireEvent.click(screen.getByText('Nernst equation sign doubt'));
    const detailDialog = screen.getByRole('dialog');
    fireEvent.click(within(detailDialog).getByRole('button', { name: /Ask Gemini to Explain/i }));

    await waitFor(() => {
      expect(within(detailDialog).getByText(/Recall Nernst equation/i)).toBeInTheDocument();
    });

    // Add takeaway note & mark resolved
    fireEvent.change(within(detailDialog).getByLabelText(/My Takeaway/i), {
      target: { value: 'Check reaction quotient Q ratio carefully' },
    });
    fireEvent.click(within(detailDialog).getByRole('button', { name: /Mark Resolved/i }));
    fireEvent.click(within(detailDialog).getByRole('button', { name: /Save Notes/i }));

    // Switch filter to Resolved and confirm it is there
    fireEvent.click(screen.getByRole('tab', { name: /^Resolved$/i }));
    expect(screen.getByText('Nernst equation sign doubt')).toBeInTheDocument();
  });

  it('extracts mistakes from Today Mistake Dump, tracks repeats/filters, and generates per-chapter revision summaries for Mistakes & Doubts', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      // 1st call: Today Mistake Dump extraction
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      completedActivities: [],
                      unfinishedTasks: [],
                      doubts: [
                        {
                          title: 'Abnormal molar mass association case',
                          questionText: 'Why does benzoic acid dimerize in benzene?',
                          subjectId: 'chemistry',
                          chapterId: 'chem-12-solutions',
                          pyqYear: 2020,
                        },
                      ],
                      mistakes: [
                        {
                          title: "Forgot Van't Hoff factor for K₂SO₄",
                          mistakeText: 'Used i=1 instead of i=3 in osmotic pressure formula',
                          correctionNote: 'Multiply π = iCRT with i = 3 for K₂SO₄',
                          mistakeType: 'formula',
                          subjectId: 'chemistry',
                          chapterId: 'chem-12-solutions',
                          sourceLabel: 'Mock #4',
                        },
                      ],
                    }),
                  },
                ],
              },
            },
          ],
        }),
      } as unknown as Response)
      // 2nd call: Per-chapter Mistake Revision Summary
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: '1. Top Weak Spot: Electrolyte Van’t Hoff factor i in colligative properties.\n2. Rule: Always check dissociation before computing π or ΔTb.',
                  },
                ],
              },
            },
          ],
        }),
      } as unknown as Response)
      // 3rd call: Per-chapter Doubts Revision Summary
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: '1. Core Theme: Dimerization lowers particle count (i < 1) via H-bonding in non-polar solvents.',
                  },
                ],
              },
            },
          ],
        }),
      } as unknown as Response);

    render(<App />);

    // Add Gemini API key
    clickTab('Settings');
    fireEvent.change(screen.getByLabelText('API Key'), { target: { value: 'AIzaMistakeKey' } });
    fireEvent.click(screen.getByRole('button', { name: /Save Gemini Settings/i }));

    // Today -> Brain Dump -> switch to Mistake Dump preset
    clickTab('Today');
    fireEvent.click(screen.getByRole('radio', { name: /Mistake Dump/i }));
    fireEvent.change(screen.getByPlaceholderText(/Dump mistakes from your test/i), {
      target: {
        value: 'Mock #4: forgot i=3 for K2SO4 in Solutions, also confused why benzoic acid dimerizes in benzene 2020 pyq',
      },
    });
    fireEvent.click(screen.getByRole('button', { name: /Log Mistakes with Gemini/i }));

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });

    // Open Study -> Mistakes and verify the captured mistake is grouped under Solutions
    clickTab('Study');
    fireEvent.click(screen.getByRole('tab', { name: /^Mistakes/i }));
    expect(screen.getByText("Forgot Van't Hoff factor for K₂SO₄")).toBeInTheDocument();
    expect(screen.getByText('Mock #4')).toBeInTheDocument();

    // Tap +1 Repeat chip -> increments to 2×
    fireEvent.click(
      screen.getByRole('button', { name: /Log repeat for "Forgot Van't Hoff factor for K₂SO₄"/i })
    );
    expect(screen.getByText('2×')).toBeInTheDocument();

    // Switch to By Chapter summary view and open Chapter Summary sheet
    fireEvent.click(screen.getByRole('tab', { name: /^By Chapter$/i }));
    expect(screen.getByText('Solutions')).toBeInTheDocument();
    expect(screen.getByText('2× total hits')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Solutions/i }));
    const summaryDialog = screen.getByRole('dialog');
    expect(within(summaryDialog).getByText(/Repeated hotspot/i)).toBeInTheDocument();

    // Generate Gemini Revision Summary for Mistakes
    fireEvent.click(within(summaryDialog).getByRole('button', { name: /Generate Summary/i }));
    await waitFor(() => {
      expect(
        within(summaryDialog).getByText(/Electrolyte Van’t Hoff factor/i)
      ).toBeInTheDocument();
    });

    // Switch scope inside Chapter Summary Sheet to Doubts and generate Doubts summary
    fireEvent.click(within(summaryDialog).getByRole('tab', { name: /^Doubts \(1\)$/i }));
    expect(within(summaryDialog).getByText('Abnormal molar mass association case')).toBeInTheDocument();

    fireEvent.click(within(summaryDialog).getByRole('button', { name: /Generate Summary/i }));
    await waitFor(() => {
      expect(within(summaryDialog).getByText(/Dimerization lowers particle count/i)).toBeInTheDocument();
    });
  });

  it('supports custom manual mistake creation, Quick Fill with Gemini, and converting a Doubt into a Mistake', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    mistakes: [
                      {
                        title: 'Sign error in mirror magnification',
                        mistakeText: 'Used +v/u instead of -v/u for spherical mirror',
                        correctionNote: 'Mirror m = -v/u; Lens m = +v/u',
                        mistakeType: 'silly',
                        subjectId: 'physics',
                        chapterId: 'phy-12-ray-optics',
                        sourceLabel: 'PYQ 2019',
                      },
                    ],
                  }),
                },
              ],
            },
          },
        ],
      }),
    } as unknown as Response);

    render(<App />);

    // Add Gemini API key
    clickTab('Settings');
    fireEvent.change(screen.getByLabelText('API Key'), { target: { value: 'AIzaQuickFillKey' } });
    fireEvent.click(screen.getByRole('button', { name: /Save Gemini Settings/i }));

    // Study -> Mistakes -> Log Mistake -> Quick Fill with Gemini
    clickTab('Study');
    fireEvent.click(screen.getByRole('tab', { name: /^Mistakes/i }));
    fireEvent.click(screen.getByRole('button', { name: /Log Mistake/i }));

    const composer = screen.getByRole('dialog');
    fireEvent.click(within(composer).getByRole('button', { name: /Quick Fill with Gemini/i }));
    fireEvent.change(within(composer).getByPlaceholderText(/Paste messy error notes/i), {
      target: { value: 'Used +v/u for mirror magnification in PYQ 2019 Ray Optics' },
    });
    fireEvent.click(within(composer).getByRole('button', { name: /Extract with Gemini/i }));

    await waitFor(() => {
      expect(within(composer).getByLabelText(/Short Title/i)).toHaveValue(
        'Sign error in mirror magnification'
      );
    });

    fireEvent.click(within(composer).getByRole('button', { name: /Save Mistake/i }));
    expect(screen.getByText('Sign error in mirror magnification')).toBeInTheDocument();

    // Now create a Doubt and convert it into a Mistake via 1-tap Log as Mistake
    fireEvent.click(screen.getByRole('tab', { name: /^Doubts/i }));
    fireEvent.click(screen.getByRole('button', { name: /New Doubt/i }));
    const doubtDialog = screen.getByRole('dialog');
    fireEvent.change(within(doubtDialog).getByLabelText(/Short Title/i), {
      target: { value: 'Bryophyte dominant phase confusion' },
    });
    fireEvent.click(within(doubtDialog).getByRole('button', { name: /Save Doubt/i }));

    // Open doubt detail and click Log as Mistake
    fireEvent.click(screen.getByText('Bryophyte dominant phase confusion'));
    const doubtDetail = screen.getByRole('dialog');
    fireEvent.click(within(doubtDetail).getByRole('button', { name: /Log as Mistake/i }));

    const convertedComposer = screen.getByRole('dialog');
    expect(within(convertedComposer).getByText('Log Doubt as Mistake')).toBeInTheDocument();
    expect(within(convertedComposer).getByLabelText(/Short Title/i)).toHaveValue(
      'Bryophyte dominant phase confusion'
    );
    fireEvent.click(within(convertedComposer).getByRole('radio', { name: /NCERT Trap/i }));
    fireEvent.click(within(convertedComposer).getByRole('button', { name: /Save Mistake/i }));

    // Verify converted mistake appears in Study -> Mistakes
    fireEvent.click(screen.getByRole('tab', { name: /^Mistakes/i }));
    expect(screen.getByText('Bryophyte dominant phase confusion')).toBeInTheDocument();
  });

  it('displays chapter shortcuts with singular/plural counts in ChapterDetailSheet and navigates cleanly', () => {
    render(<App />);
    clickTab('Study');

    // Add 1 active mistake in Chemistry -> Solutions
    fireEvent.click(screen.getByRole('tab', { name: /^Mistakes/i }));
    fireEvent.click(screen.getByRole('button', { name: /Log Mistake/i }));
    const composer = screen.getByRole('dialog');
    fireEvent.click(within(composer).getByRole('radio', { name: 'Chemistry' }));
    fireEvent.change(within(composer).getByLabelText(/NCERT Chapter/i), {
      target: { value: 'chem-12-solutions' },
    });
    fireEvent.change(within(composer).getByLabelText(/Short Title/i), {
      target: { value: 'Forgot Van’t Hoff factor' },
    });
    fireEvent.click(within(composer).getByRole('button', { name: /Save Mistake/i }));

    // Go back to Chapters -> Chemistry -> open Solutions detail sheet
    fireEvent.click(screen.getByRole('tab', { name: /^Chapters$/i }));
    fireEvent.click(screen.getByRole('tab', { name: /Chemistry/i }));
    fireEvent.click(screen.getByText('Solutions'));

    const sheet = screen.getByRole('dialog');
    const shortcuts = within(sheet).getByRole('group', { name: /Chapter shortcuts/i });
    expect(within(shortcuts).getByRole('button', { name: /Chapter Summary/i })).toBeInTheDocument();
    expect(within(shortcuts).getByRole('button', { name: /^1 Mistake$/i })).toBeInTheDocument();
    expect(within(shortcuts).getByRole('button', { name: /^Doubts$/i })).toBeInTheDocument();

    // Clicking "1 Mistake" navigates directly to filtered Mistakes sub-tab
    fireEvent.click(within(shortcuts).getByRole('button', { name: /^1 Mistake$/i }));
    expect(screen.getByRole('tab', { name: /^Mistakes/i })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('Forgot Van’t Hoff factor')).toBeInTheDocument();

    // Re-open Solutions detail sheet and open Chapter Summary shortcut
    fireEvent.click(screen.getByRole('tab', { name: /^Chapters$/i }));
    fireEvent.click(screen.getByText('Solutions'));
    const reopenedSheet = screen.getByRole('dialog');
    fireEvent.click(within(reopenedSheet).getByRole('button', { name: /Chapter Summary/i }));

    const summaryDialog = screen.getByRole('dialog');
    expect(within(summaryDialog).getByRole('heading', { name: 'Solutions' })).toBeInTheDocument();
    expect(within(summaryDialog).getByText('Forgot Van’t Hoff factor')).toBeInTheDocument();
  });

  it('runs the Revision Planner flow: studies chapter, generates gemini-3.5-flash-lite checklist, handles snooze/undo, completes with confidence without firing extra coverage AI calls, updates Schedule & Retention, and sends to Plan', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    coachNote: 'Focus on Ray Optics sign conventions and prism formulas today.',
                    items: [
                      {
                        subjectId: 'physics',
                        chapterId: 'phy-12-ray-optics',
                        title: 'Mirror & Lens Sign Drill',
                        directive: 'Write mirror and lens maker equations from memory and verify R2 signs.',
                        mode: 'formula_recall',
                        estimatedMinutes: 15,
                        reasonTag: 'High Volatility',
                        priority: 'high',
                      },
                      {
                        subjectId: 'physics',
                        chapterId: 'phy-12-ray-optics',
                        title: 'Prism Minimum Deviation Recall',
                        directive: 'Derive μ = sin((A + δm)/2) / sin(A/2) without looking at notes.',
                        mode: 'active_recall',
                        estimatedMinutes: 10,
                        reasonTag: 'First Revision',
                        priority: 'medium',
                      },
                    ],
                  }),
                },
              ],
            },
          },
        ],
      }),
    } as unknown as Response);

    render(<App />);

    // 1. Configure Gemini API key & confirm Revision Planner Model defaults to gemini-3.5-flash-lite
    clickTab('Settings');
    const revModelSelect = screen.getByLabelText('Revision Planner Model') as HTMLSelectElement;
    expect(revModelSelect.value).toBe('gemini-3.5-flash-lite');
    expect((screen.getByLabelText('Model') as HTMLSelectElement).value).toBe('gemini-4-hydrogen');

    fireEvent.change(screen.getByLabelText('API Key'), { target: { value: 'AIzaRevKey' } });
    fireEvent.click(screen.getByRole('button', { name: /Save Gemini Settings/i }));

    // 2. Study a chapter (set manual coverage to 50% on Ray Optics so it auto-enrolls)
    clickTab('Study');
    fireEvent.click(screen.getByText('Ray Optics and Optical Instruments'));
    const detailSheet = screen.getByRole('dialog');
    fireEvent.click(within(detailSheet).getByRole('button', { name: /Manual override percentage/i }));
    fireEvent.change(within(detailSheet).getByLabelText(/Manual chapter coverage percentage/i), {
      target: { value: '50' },
    });
    fireEvent.click(within(detailSheet).getByRole('button', { name: /Close chapter details/i }));

    // 3. Open Study -> Revise and generate checklist with mocked gemini-3.5-flash-lite
    fireEvent.click(screen.getByRole('tab', { name: /^Revise$/i }));
    fireEvent.click(screen.getByRole('button', { name: /Generate Checklist/i }));

    await waitFor(() => {
      expect(screen.getByText('Mirror & Lens Sign Drill')).toBeInTheDocument();
      expect(screen.getByText('Prism Minimum Deviation Recall')).toBeInTheDocument();
    });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy.mock.calls[0][0]).toContain('/models/gemini-3.5-flash-lite:generateContent');
    expect(screen.getByText(/0\/2 done · ~25m left/i)).toBeInTheDocument();

    // 4. Snooze second item -> excluded from X/Y counter & renders dimmed with Undo chip
    fireEvent.click(screen.getByRole('button', { name: /Snooze "Prism Minimum Deviation Recall" to tomorrow/i }));
    expect(screen.getByText(/0\/1 done · ~15m left · 1 snoozed/i)).toBeInTheDocument();
    const physicsSection = screen.getByRole('region', { name: /Physics revision/i });
    const snoozedPill = within(physicsSection).getByText('Snoozed to tomorrow');
    expect(snoozedPill).toBeInTheDocument();
    expect(snoozedPill.closest('.revision-item-row')).toHaveClass('revision-item-row--snoozed');

    // Undo snooze -> restored to counter
    fireEvent.click(screen.getByRole('button', { name: /Undo snooze for "Prism Minimum Deviation Recall"/i }));
    expect(screen.getByText(/0\/2 done · ~25m left/i)).toBeInTheDocument();

    // 5. Send second item to Plan
    fireEvent.click(screen.getByRole('button', { name: /Send "Prism Minimum Deviation Recall" to Plan/i }));

    // 6. Complete first item with confidence 'Okay' (Also log to Today checked by default)
    fireEvent.click(screen.getByRole('button', { name: /Complete revision "Mirror & Lens Sign Drill"/i }));
    const confidenceGroup = screen.getByRole('group', { name: /Rate recall confidence/i });
    fireEvent.click(within(confidenceGroup).getByRole('button', { name: /^Okay ·/i }));

    expect(screen.getByText(/1\/2 done · ~10m left/i)).toBeInTheDocument();
    // Ensure completing with Also log to Today did NOT fire an extra background refreshChapterCoverageWithAi fetch call
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // 7. Verify Schedule and Retention reflect updated R1 cycle
    fireEvent.click(screen.getByRole('tab', { name: /^Schedule/i }));
    expect(screen.getByText('Next 7 Days')).toBeInTheDocument();
    expect(screen.getByText('Ray Optics and Optical Instruments')).toBeInTheDocument();
    expect(screen.getByText('R1')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /^Retention$/i }));
    expect(screen.getByText('Ray Optics and Optical Instruments')).toBeInTheDocument();
    expect(screen.getByText(/Revised today/i)).toBeInTheDocument();

    // 8. Verify item sent to Plan appears in Plan view & revision log appears in Today view
    clickTab('Plan');
    expect(screen.getByText('Prism Minimum Deviation Recall')).toBeInTheDocument();

    clickTab('Today');
    expect(
      screen.getByText(/Revised Ray Optics and Optical Instruments: Mirror & Lens Sign Drill \(R1\)/i)
    ).toBeInTheDocument();
  });

  it('supports offline deterministic revision fallback and ChapterDetailSheet revision enroll/pause & manual checkoff', async () => {
    render(<App />);

    // Open Study -> Chapters -> open Plant Kingdom in Biology -> Enroll manually & Mark Revised
    clickTab('Study');
    fireEvent.click(screen.getByRole('tab', { name: /Biology/i }));
    fireEvent.click(screen.getByText('Plant Kingdom'));

    const sheet = screen.getByRole('dialog');
    fireEvent.click(within(sheet).getByRole('button', { name: /Enroll Revision/i }));
    expect(within(sheet).getByRole('button', { name: /Pause Revision/i })).toBeInTheDocument();

    fireEvent.click(within(sheet).getByRole('button', { name: /Mark Revised/i }));
    const recallGroup = within(sheet).getByRole('group', { name: /Rate chapter recall/i });
    fireEvent.click(within(recallGroup).getByRole('button', { name: /^Shaky · 2d$/i }));
    expect(within(sheet).getByText('R1')).toBeInTheDocument();
    fireEvent.click(within(sheet).getByRole('button', { name: /Close chapter details/i }));

    // Open Study -> Revise without Gemini API key -> generates offline deterministic plan
    fireEvent.click(screen.getByRole('tab', { name: /^Revise$/i }));
    expect(screen.getByText('Offline')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Generate Checklist/i }));

    await waitFor(() => {
      expect(screen.getByText(/NCERT facts & examples — Plant Kingdom/i)).toBeInTheDocument();
      expect(screen.getByText(/0\/1 done/i)).toBeInTheDocument();
    });
  });

  it('auto-detects Brain Dump revisions, updates R1 + Shaky (+2d), auto-completes Today checklist without extra coverage AI call, and renders Revised pill', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      // 1st call: Generate Today's revision checklist
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      coachNote: 'Drill Ray Optics sign rules today.',
                      items: [
                        {
                          subjectId: 'physics',
                          chapterId: 'phy-12-ray-optics',
                          title: 'Mirror & Lens Sign Drill',
                          directive: 'Review mirror & lens sign rules and prism deviation.',
                          mode: 'formula_recall',
                          estimatedMinutes: 15,
                          reasonTag: 'High Volatility',
                          priority: 'high',
                        },
                      ],
                    }),
                  },
                ],
              },
            },
          ],
        }),
      } as unknown as Response)
      // 2nd call: Today Brain Dump returning isRevision: true, revisionConfidence: 'shaky'
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      completedActivities: [
                        {
                          title: 'Revised Ray Optics sign conventions, felt shaky on prism',
                          category: 'Learning',
                          matchedOpenTaskId: null,
                          subjectId: 'physics',
                          chapterId: 'phy-12-ray-optics',
                          isRevision: true,
                          revisionConfidence: 'shaky',
                        },
                      ],
                      unfinishedTasks: [],
                      doubts: [],
                      mistakes: [],
                    }),
                  },
                ],
              },
            },
          ],
        }),
      } as unknown as Response);

    render(<App />);

    // 1. Configure Gemini API key
    clickTab('Settings');
    fireEvent.change(screen.getByLabelText('API Key'), { target: { value: 'AIzaPhase2Key' } });
    fireEvent.click(screen.getByRole('button', { name: /Save Gemini Settings/i }));

    // 2. Give Ray Optics 50% coverage so it is enrolled & already has coveragePercent > 0
    clickTab('Study');
    fireEvent.click(screen.getByText('Ray Optics and Optical Instruments'));
    const detailSheet = screen.getByRole('dialog');
    fireEvent.click(within(detailSheet).getByRole('button', { name: /Manual override percentage/i }));
    fireEvent.change(within(detailSheet).getByLabelText(/Manual chapter coverage percentage/i), {
      target: { value: '50' },
    });
    fireEvent.click(within(detailSheet).getByRole('button', { name: /Close chapter details/i }));

    // 3. Generate Today's revision checklist containing Ray Optics
    fireEvent.click(screen.getByRole('tab', { name: /^Revise$/i }));
    fireEvent.click(screen.getByRole('button', { name: /Generate Checklist/i }));
    await waitFor(() => {
      expect(screen.getByText('Mirror & Lens Sign Drill')).toBeInTheDocument();
    });
    expect(screen.getByText(/0\/1 done/i)).toBeInTheDocument();

    // 4. Go to Today and brain dump the revision
    clickTab('Today');
    fireEvent.change(screen.getByPlaceholderText(/Dump what you got done today/i), {
      target: { value: 'Revised Ray Optics sign conventions, felt shaky on prism' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Log with Gemini/i }));

    await waitFor(() => {
      expect(
        screen.getByText('Revised Ray Optics sign conventions, felt shaky on prism')
      ).toBeInTheDocument();
    });

    // Revised pill is shown on Today log row
    expect(screen.getByText('Revised')).toBeInTheDocument();

    // Verify NO extra background coverage AI fetch call was fired (still exactly 2 calls total)
    await new Promise((resolve) => setTimeout(resolve, 450));
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    // 5. Return to Study -> Revise -> verify Today checklist auto-completed with Shaky confidence
    clickTab('Study');
    fireEvent.click(screen.getByRole('tab', { name: /^Revise$/i }));
    expect(screen.getByText(/1\/1 done/i)).toBeInTheDocument();
    expect(screen.getByText('Shaky')).toBeInTheDocument();

    // 6. Verify Schedule / Retention reflects R1 with +2d due date
    fireEvent.click(screen.getByRole('tab', { name: /^Retention$/i }));
    expect(screen.getByText('Ray Optics and Optical Instruments')).toBeInTheDocument();
    expect(screen.getByText('R1')).toBeInTheDocument();
    expect(screen.getByText(/In 2d/i)).toBeInTheDocument();
  });

  it('syncs Plan task check-off back to Today revision checklist and updates chapter R# automatically', async () => {
    render(<App />);

    // Enroll Plant Kingdom and generate offline revision plan
    clickTab('Study');
    fireEvent.click(screen.getByRole('tab', { name: /Biology/i }));
    fireEvent.click(screen.getByText('Plant Kingdom'));
    const sheet = screen.getByRole('dialog');
    fireEvent.click(within(sheet).getByRole('button', { name: /Manual override percentage/i }));
    fireEvent.change(within(sheet).getByLabelText(/Manual chapter coverage percentage/i), {
      target: { value: '50' },
    });
    fireEvent.click(within(sheet).getByRole('button', { name: /Close chapter details/i }));

    fireEvent.click(screen.getByRole('tab', { name: /^Revise$/i }));
    fireEvent.click(screen.getByRole('button', { name: /Generate Checklist/i }));

    await waitFor(() => {
      expect(screen.getByText(/NCERT facts & examples — Plant Kingdom/i)).toBeInTheDocument();
    });

    // Send item to Plan
    fireEvent.click(
      screen.getByRole('button', {
        name: /Send "NCERT facts & examples — Plant Kingdom" to Plan/i,
      })
    );

    // Switch to Plan and check off the task
    clickTab('Plan');
    fireEvent.click(
      screen.getByRole('button', {
        name: /Complete "NCERT facts & examples — Plant Kingdom"/i,
      })
    );

    // Confirm Today has exactly 1 log entry with the Revised badge (no duplicate logs)
    clickTab('Today');
    expect(screen.getAllByText(/NCERT facts & examples — Plant Kingdom/i)).toHaveLength(1);
    expect(screen.getByText('Revised')).toBeInTheDocument();

    // Return to Study -> Revise -> confirm checklist item is auto-completed and chapter is R1
    clickTab('Study');
    fireEvent.click(screen.getByRole('tab', { name: /^Revise$/i }));
    expect(screen.getByText(/1\/1 done/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: /^Retention$/i }));
    expect(screen.getByText('Plant Kingdom')).toBeInTheDocument();
    expect(screen.getByText('R1')).toBeInTheDocument();
  });

  it('stores PDFs & cloud links in Chapter Study Vault, shows Vault (N) shortcut on Revise Today rows, and supports viewing, editing, and deleting', async () => {
    render(<App />);

    // 1. Make Ray Optics eligible and generate offline Today checklist
    clickTab('Study');
    fireEvent.click(screen.getByText('Ray Optics and Optical Instruments'));
    const detailSheet = screen.getByRole('dialog');
    fireEvent.click(within(detailSheet).getByRole('button', { name: /Manual override percentage/i }));
    fireEvent.change(within(detailSheet).getByLabelText(/Manual chapter coverage percentage/i), {
      target: { value: '50' },
    });

    // Add a PDF directly from ChapterDetailSheet's Chapter Vault section
    fireEvent.click(within(detailSheet).getByRole('button', { name: /Add PDF \/ Photo/i }));

    const uploadDialog = screen.getByRole('dialog');
    const pdfFile = new File(['%PDF-1.4 sample formula sheet'], 'ray-optics-formulas.pdf', {
      type: 'application/pdf',
    });
    const fileInput = within(uploadDialog).getByLabelText(/Choose photo or PDF file/i);
    fireEvent.change(fileInput, { target: { files: [pdfFile] } });

    await waitFor(() => {
      expect(within(uploadDialog).getByLabelText(/^Title$/i)).toHaveValue('ray optics formulas');
    });
    fireEvent.change(within(uploadDialog).getByLabelText(/^Title$/i), {
      target: { value: 'Ray Optics Formula Sheet' },
    });
    fireEvent.click(within(uploadDialog).getByRole('radio', { name: 'Formulas' }));
    fireEvent.click(within(uploadDialog).getByRole('button', { name: /Save to Vault/i }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    // 2. Open Study -> Revise -> Vault and verify chapter grouping & add a Cloud Link
    fireEvent.click(screen.getByRole('tab', { name: /^Revise$/i }));
    fireEvent.click(screen.getByRole('tab', { name: /^Vault \(1\)$/i }));
    expect(screen.getByText(/1 file across 1 chapter/i)).toBeInTheDocument();
    expect(screen.getByText(/Ray Optics and Optical Instruments/i)).toBeInTheDocument();
    expect(screen.getByText('Ray Optics Formula Sheet')).toBeInTheDocument();

    // Add a second item (Cloud Link) under the same chapter using the chapter's Add button
    fireEvent.click(
      screen.getByRole('button', { name: /Add Vault item to Ray Optics and Optical Instruments/i })
    );
    const linkDialog = screen.getByRole('dialog');
    fireEvent.click(within(linkDialog).getByRole('tab', { name: /Cloud Link/i }));
    fireEvent.change(within(linkDialog).getByLabelText(/Link URL/i), {
      target: { value: 'https://drive.google.com/file/d/ray-optics-notes/view' },
    });
    fireEvent.change(within(linkDialog).getByLabelText(/^Title$/i), {
      target: { value: 'Ray Optics Short Notes Drive' },
    });
    fireEvent.click(within(linkDialog).getByRole('button', { name: /Save to Vault/i }));

    await waitFor(() => {
      expect(screen.getByText('Ray Optics Short Notes Drive')).toBeInTheDocument();
    });
    expect(screen.getByText(/2 files across 1 chapter/i)).toBeInTheDocument();

    // Verify localStorage strips inlineDataUrl binaries
    const storedVaultRaw = localStorage.getItem('strike.vaultResources.v1');
    expect(storedVaultRaw).toBeTruthy();
    expect(storedVaultRaw).not.toContain('data:application/pdf');

    // 3. Switch to Revise -> Today, generate checklist, and verify Vault (2) chip appears & opens viewer
    fireEvent.click(screen.getByRole('tab', { name: /^Today$/i }));
    fireEvent.click(screen.getByRole('button', { name: /Generate Checklist/i }));

    const vaultShortcut = await screen.findByRole('button', { name: /Open Vault for Ray Optics/i });
    expect(vaultShortcut).toHaveTextContent('Vault (2)');
    fireEvent.click(vaultShortcut);

    // 4. Inside VaultViewerSheet: verify sibling navigation (1/2), edit title, and delete
    const viewer = screen.getByRole('dialog');
    expect(within(viewer).getByText('1/2')).toBeInTheDocument();
    fireEvent.click(within(viewer).getByRole('button', { name: /Next chapter item/i }));
    expect(within(viewer).getByText('2/2')).toBeInTheDocument();

    // Edit active item
    fireEvent.click(within(viewer).getByRole('button', { name: /Edit Details/i }));
    const editDialog = screen.getByRole('dialog');
    fireEvent.change(within(editDialog).getByLabelText(/^Title$/i), {
      target: { value: 'Ray Optics Master Formula PDF' },
    });
    fireEvent.click(within(editDialog).getByRole('button', { name: /Save Changes/i }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    // Open Vault tab and verify updated title, then open viewer and delete it
    fireEvent.click(screen.getByRole('tab', { name: /^Vault \(2\)$/i }));
    expect(screen.getByText('Ray Optics Master Formula PDF')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Ray Optics Master Formula PDF'));

    const viewerToDelete = screen.getByRole('dialog');
    fireEvent.click(
      within(viewerToDelete).getByRole('button', { name: /Delete "Ray Optics Master Formula PDF"/i })
    );

    await waitFor(() => {
      expect(screen.queryByText('Ray Optics Master Formula PDF')).not.toBeInTheDocument();
    });
  });

  it('renders full multi-part Markdown + LaTeX Gemini explanations with KaTeX in DoubtDetailSheet without truncation', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        candidates: [
          {
            finishReason: 'STOP',
            content: {
              parts: [
                { thought: true, text: 'Hidden internal thinking scratchpad.' },
                {
                  text: '**Step 1:** Recall the Nernst equation $E = E^\\circ - \\frac{0.059}{n}\\log Q$.\n\n',
                },
                {
                  text: '\\[ \\Delta G = -nFE \\]\n\n**Exam Takeaway:** Always verify the number of electrons $n$ before calculating the final potential.',
                },
              ],
            },
          },
        ],
      }),
    } as unknown as Response);

    render(<App />);

    // Add Gemini API key
    clickTab('Settings');
    fireEvent.change(screen.getByLabelText('API Key'), { target: { value: 'AIzaMathKey' } });
    fireEvent.click(screen.getByRole('button', { name: /Save Gemini Settings/i }));

    // Create a doubt and ask Gemini to explain
    clickTab('Study');
    fireEvent.click(screen.getByRole('tab', { name: /^Doubts/i }));
    fireEvent.click(screen.getByRole('button', { name: /New Doubt/i }));
    const composer = screen.getByRole('dialog');
    fireEvent.click(within(composer).getByRole('radio', { name: 'Chemistry' }));
    fireEvent.change(within(composer).getByLabelText(/Short Title/i), {
      target: { value: 'Nernst and Gibbs free energy link' },
    });
    fireEvent.click(within(composer).getByRole('button', { name: /Save Doubt/i }));

    fireEvent.click(screen.getByText('Nernst and Gibbs free energy link'));
    const detailDialog = screen.getByRole('dialog');
    fireEvent.click(within(detailDialog).getByRole('button', { name: /Ask Gemini to Explain/i }));

    await waitFor(() => {
      expect(
        within(detailDialog).getByText(/Always verify the number of electrons/i)
      ).toBeInTheDocument();
    });

    // Hidden thinking block is excluded, full end text is visible, and KaTeX markup rendered
    expect(within(detailDialog).queryByText(/Hidden internal thinking/i)).not.toBeInTheDocument();
    expect(within(detailDialog).getByText(/calculating the final potential/i)).toBeInTheDocument();
    const katexNodes = detailDialog.querySelectorAll('.katex');
    expect(katexNodes.length).toBeGreaterThanOrEqual(2);
  });

  it('sets Target Exam Date & Label in Settings, shows Exam Countdown Pill + compressed confidence previews, and rebalances overdue chapters in Schedule', () => {
    const today = new Date();
    const toLocalKey = (offsetDays: number) => {
      const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + offsetDays, 12, 0, 0);
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${y}-${m}-${day}`;
    };

    const examIn20Days = toLocalKey(20);
    const fiveDaysAgo = toLocalKey(-5);
    const threeDaysAgo = toLocalKey(-3);

    // Seed 3 overdue chapters (Physics, Chemistry, Biology) in localStorage before rendering
    localStorage.setItem(
      'strike.chapterProgress.v1',
      JSON.stringify({
        'phy-12-ray-optics': {
          chapterId: 'phy-12-ray-optics',
          subjectId: 'physics',
          coveragePercent: 80,
          coverageSource: 'manual',
          completedPyqYears: [2024],
          revisionCount: 3,
          lastRevisedDateKey: fiveDaysAgo,
          nextDueDateKey: threeDaysAgo,
          revisionIntervalDays: 15,
          lastConfidence: 'solid',
          updatedAt: 1000,
        },
        'chem-12-electrochemistry': {
          chapterId: 'chem-12-electrochemistry',
          subjectId: 'chemistry',
          coveragePercent: 75,
          coverageSource: 'manual',
          completedPyqYears: [2024],
          revisionCount: 2,
          lastRevisedDateKey: fiveDaysAgo,
          nextDueDateKey: threeDaysAgo,
          revisionIntervalDays: 7,
          lastConfidence: 'okay',
          updatedAt: 1000,
        },
        'bio-11-plant-kingdom': {
          chapterId: 'bio-11-plant-kingdom',
          subjectId: 'biology',
          coveragePercent: 70,
          coverageSource: 'manual',
          completedPyqYears: [],
          revisionCount: 2,
          lastRevisedDateKey: fiveDaysAgo,
          nextDueDateKey: threeDaysAgo,
          revisionIntervalDays: 7,
          lastConfidence: 'okay',
          updatedAt: 1000,
        },
      })
    );

    render(<App />);

    // 1. Set Target Exam Date (20d out -> final_month, max 7d) & Target Exam Label in Settings
    clickTab('Settings');
    expect((screen.getByLabelText('Model') as HTMLSelectElement).value).toBe('gemini-4-hydrogen');
    expect((screen.getByLabelText('Revision Planner Model') as HTMLSelectElement).value).toBe(
      'gemini-3.5-flash-lite'
    );

    fireEvent.change(screen.getByLabelText('Target Exam Date'), {
      target: { value: examIn20Days },
    });
    fireEvent.change(screen.getByLabelText('Target Exam Label'), {
      target: { value: 'NEET 2027' },
    });

    // 2. Open Study -> Revise and confirm Exam Countdown Pill appears
    clickTab('Study');
    fireEvent.click(screen.getByRole('tab', { name: /^Revise$/i }));
    expect(screen.getByText('20d left · Final Lap')).toBeInTheDocument();
    expect(screen.getByText(/NEET 2027 · max 7d/i)).toBeInTheDocument();

    // 3. Switch to Schedule -> check compressed confidence previews on R3 chapter (Solid capped at 7d)
    fireEvent.click(screen.getByRole('tab', { name: /^Schedule/i }));
    expect(screen.getByText('3 overdue chapters queued')).toBeInTheDocument();

    const overdueSection = screen.getByRole('region', { name: /^Overdue$/i });
    const rayOpticsRow = within(overdueSection)
      .getByText('Ray Optics and Optical Instruments')
      .closest('.revision-schedule-row')!;
    fireEvent.click(within(rayOpticsRow as HTMLElement).getByRole('button', { name: /^Revised$/i }));
    const confidenceGroup = within(rayOpticsRow as HTMLElement).getByRole('group', {
      name: /Rate recall confidence/i,
    });
    // Without exam compression, R3 high-volatility Solid would be 32d; with 20d Final Lap cap, it is <= 7d
    const solidBtn = within(confidenceGroup).getByRole('button', { name: /^Solid ·/i });
    expect(solidBtn).toHaveTextContent('Solid · 7d');

    // 4. Rebalance Backlog across 3d -> Overdue section clears and redistributes to Due Today & Next 7 Days
    fireEvent.click(screen.getByRole('button', { name: /Rebalance Backlog/i }));
    const spreadOptions = screen.getByRole('radiogroup', { name: /Spread days/i });
    fireEvent.click(within(spreadOptions).getByRole('radio', { name: '3d' }));
    fireEvent.click(screen.getByRole('button', { name: /^Apply$/i }));

    expect(screen.queryByRole('region', { name: /^Overdue$/i })).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: /^Due Today$/i })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: /^Next 7 Days$/i })).toBeInTheDocument();
  });

  it('creates, previews, persists, searches, views, and edits a Markdown + LaTeX + GFM table note in Chapter Study Vault', async () => {
    render(<App />);

    // 1. Navigate to Study -> Revise -> Vault and open Add modal
    clickTab('Study');
    fireEvent.click(screen.getByRole('tab', { name: /^Revise$/i }));
    fireEvent.click(screen.getByRole('tab', { name: /^Vault$/i }));
    fireEvent.click(screen.getByRole('button', { name: /Add File \/ Link/i }));

    const composer = screen.getByRole('dialog');
    fireEvent.click(within(composer).getByRole('tab', { name: /^Markdown Note$/i }));

    // Switching to Markdown Note defaults tag from 'trends' to 'short_notes'
    expect(within(composer).getByRole('radio', { name: 'Short Notes' })).toHaveAttribute(
      'aria-checked',
      'true'
    );

    const initialMarkdown = [
      '## Electrochemistry Core Formulas',
      '- Nernst equation: $E = E^\\circ - \\frac{0.059}{n}\\log Q$',
      '',
      '\\[ \\Delta G = -nFE \\]',
      '',
      '| Cell Type | Spontaneity |',
      '| --- | --- |',
      '| Galvanic | Spontaneous |',
      '| Electrolytic | Non-spontaneous |',
    ].join('\n');

    fireEvent.change(within(composer).getByLabelText(/^Title$/i), {
      target: { value: 'Nernst & Gibbs Revision Sheet' },
    });
    fireEvent.change(within(composer).getByLabelText(/Markdown and LaTeX content/i), {
      target: { value: initialMarkdown },
    });

    // Toggle Preview tab before saving and confirm KaTeX + GFM table render
    fireEvent.click(within(composer).getByRole('tab', { name: /^Preview$/i }));
    expect(composer.querySelectorAll('.katex').length).toBeGreaterThanOrEqual(2);
    expect(composer.querySelector('table')).toBeInTheDocument();
    expect(within(composer).getByText('Galvanic')).toBeInTheDocument();

    // Save to Vault
    fireEvent.click(within(composer).getByRole('button', { name: /Save to Vault/i }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    // 2. Verify localStorage persistence keeps markdownContent intact with syncState: 'cloud'
    const storedVaultRaw = localStorage.getItem('strike.vaultResources.v1');
    expect(storedVaultRaw).toBeTruthy();
    const storedVault = JSON.parse(storedVaultRaw!) as Array<{
      resourceType: string;
      markdownContent?: string;
      syncState: string;
      inlineDataUrl?: string | null;
    }>;
    expect(storedVault).toHaveLength(1);
    expect(storedVault[0]).toMatchObject({
      resourceType: 'markdown',
      syncState: 'cloud',
      inlineDataUrl: null,
    });
    expect(storedVault[0].markdownContent).toContain('\\Delta G = -nFE');

    // 3. Search Vault by a term inside the Markdown body
    const searchInput = screen.getByPlaceholderText(/Search notes, formulas/i);
    fireEvent.change(searchInput, { target: { value: 'Electrolytic' } });
    expect(screen.getByText('Nernst & Gibbs Revision Sheet')).toBeInTheDocument();

    fireEvent.change(searchInput, { target: { value: 'NonexistentReagentXYZ' } });
    expect(screen.queryByText('Nernst & Gibbs Revision Sheet')).not.toBeInTheDocument();

    fireEvent.change(searchInput, { target: { value: 'Nernst' } });
    expect(screen.getByText('Nernst & Gibbs Revision Sheet')).toBeInTheDocument();

    // 4. Open note in VaultViewerSheet -> confirm KaTeX + table render -> Edit Details -> update & verify
    fireEvent.click(screen.getByText('Nernst & Gibbs Revision Sheet'));
    const viewer = screen.getByRole('dialog');
    expect(viewer.querySelectorAll('.katex').length).toBeGreaterThanOrEqual(2);
    expect(viewer.querySelector('table')).toBeInTheDocument();
    expect(within(viewer).getByRole('button', { name: /Copy Markdown/i })).toBeInTheDocument();
    expect(within(viewer).getByRole('button', { name: /Download \.md/i })).toBeInTheDocument();

    fireEvent.click(within(viewer).getByRole('button', { name: /Edit Details/i }));
    const editDialog = screen.getByRole('dialog');
    const updatedMarkdown = [
      '## Updated Kohlrausch Law Sheet',
      '- Molar conductivity: $\\Lambda_m^\\circ = \\lambda_+^\\circ + \\lambda_-^\\circ$',
      '',
      '$$\\alpha = \\frac{\\Lambda_m}{\\Lambda_m^\\circ}$$',
    ].join('\n');

    fireEvent.change(within(editDialog).getByLabelText(/Markdown and LaTeX content/i), {
      target: { value: updatedMarkdown },
    });
    fireEvent.click(within(editDialog).getByRole('button', { name: /Save Changes/i }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    // Clear search, re-open note, and verify updated content renders with KaTeX
    fireEvent.change(searchInput, { target: { value: '' } });
    fireEvent.click(screen.getByText('Nernst & Gibbs Revision Sheet'));
    const reopenedViewer = screen.getByRole('dialog');
    expect(within(reopenedViewer).getByText('Updated Kohlrausch Law Sheet')).toBeInTheDocument();
    expect(reopenedViewer.querySelectorAll('.katex').length).toBeGreaterThanOrEqual(2);
  });
});
