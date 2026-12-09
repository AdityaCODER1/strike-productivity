import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import App from '../App';

describe('Custom Habit Tracker & Calendar-Week Heat Map Flow', () => {
  beforeEach(() => {
    localStorage.clear();
    // Wednesday Dec 9, 2026 -> Mon Dec 7 – Sun Dec 13 calendar week
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 9, 12, 0, 0));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('creates daily & weekday habits, updates Calendar-Week Heat Map, syncs with Daily Log card, and backfills an earlier day', () => {
    render(<App />);

    // Default tab is Today -> Daily Log
    expect(screen.getByPlaceholderText(/Dump what you got done today/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Log with Gemini/i })).toBeInTheDocument();

    // Switch Today -> Habits
    fireEvent.click(screen.getByRole('tab', { name: 'Habits' }));
    expect(screen.getByTestId('habit-week-range')).toHaveTextContent('Dec 7 – Dec 13');
    expect(screen.getByRole('button', { name: 'Next week' })).toBeDisabled();

    // 1. Create a daily habit
    fireEvent.click(screen.getByRole('button', { name: /Create First Habit/i }));
    const nameInput = screen.getByLabelText('Habit Name');
    fireEvent.change(nameInput, { target: { value: 'Solve 30 Physics MCQs' } });
    fireEvent.click(screen.getByRole('button', { name: /Save Habit/i }));

    const habitsList = screen.getByRole('region', { name: /Habits · Today/i });
    expect(within(habitsList).getByText('Solve 30 Physics MCQs')).toBeInTheDocument();

    // 2. Create a specific-weekday habit (Mon / Wed / Fri) and verify Save guard on 0 weekdays
    fireEvent.click(screen.getByRole('button', { name: /New Habit/i }));
    fireEvent.change(screen.getByLabelText('Habit Name'), {
      target: { value: 'Organic Named Reactions' },
    });
    fireEvent.click(screen.getByRole('tab', { name: 'Specific days' }));

    const saveBtn = screen.getByRole('button', { name: /Save Habit/i });
    expect(saveBtn).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Mon' }));
    fireEvent.click(screen.getByRole('button', { name: 'Wed' }));
    fireEvent.click(screen.getByRole('button', { name: 'Fri' }));
    expect(saveBtn).not.toBeDisabled();
    fireEvent.click(saveBtn);

    expect(within(habitsList).getByText('Organic Named Reactions')).toBeInTheDocument();
    expect(within(habitsList).getByText('Mon · Wed · Fri')).toBeInTheDocument();

    // Verify today's (Wed Dec 9) heat map tile starts at 0/2, level 0
    const weekStrip = screen.getByRole('group', { name: 'Selected calendar week' });
    const todayTile = weekStrip.querySelector('button[data-date-key="2026-12-09"]') as HTMLButtonElement;
    expect(todayTile).not.toBeNull();
    expect(todayTile).toHaveAttribute('data-level', '0');
    expect(todayTile).toHaveTextContent('0/2');

    // Check off both habits on Today (Wed Dec 9)
    fireEvent.click(screen.getByLabelText('Toggle Solve 30 Physics MCQs for 2026-12-09'));
    expect(todayTile).toHaveTextContent('1/2');
    expect(todayTile).toHaveAttribute('data-level', '2');

    fireEvent.click(screen.getByLabelText('Toggle Organic Named Reactions for 2026-12-09'));
    expect(todayTile).toHaveTextContent('2/2');
    expect(todayTile).toHaveAttribute('data-level', '4');

    // Switch back to Today -> Daily Log and verify Today's Habits quick check-in card
    fireEvent.click(screen.getByRole('tab', { name: 'Daily Log' }));
    const todayHabitsCard = screen.getByLabelText("Today's Habits");
    expect(within(todayHabitsCard).getByText('2/2 done')).toBeInTheDocument();

    // Toggle one habit directly from the Daily Log card
    fireEvent.click(within(todayHabitsCard).getByRole('button', { name: 'Solve 30 Physics MCQs' }));
    expect(within(todayHabitsCard).getByText('1/2 done')).toBeInTheDocument();

    // Jump back to Habits via "Heat Map" button on the quick card
    fireEvent.click(within(todayHabitsCard).getByRole('button', { name: /Heat Map/i }));

    // Select an earlier day in the calendar week (Mon Dec 7) and toggle a backfill check-in
    const weekStripAgain = screen.getByRole('group', { name: 'Selected calendar week' });
    const mondayTile = weekStripAgain.querySelector(
      'button[data-date-key="2026-12-07"]'
    ) as HTMLButtonElement;
    expect(mondayTile).toHaveAttribute('data-level', '0');
    expect(mondayTile).toHaveTextContent('0/2');

    fireEvent.click(mondayTile);
    expect(mondayTile).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(screen.getByLabelText('Toggle Solve 30 Physics MCQs for 2026-12-07'));
    fireEvent.click(screen.getByLabelText('Toggle Organic Named Reactions for 2026-12-07'));
    expect(mondayTile).toHaveTextContent('2/2');
    expect(mondayTile).toHaveAttribute('data-level', '4');
  });
});
