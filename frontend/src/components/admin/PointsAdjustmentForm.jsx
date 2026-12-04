import React, { useState } from 'react';

// Same limit the server enforces on one bonus or penalty.
const MAX_POINTS_CHANGE = 1000;

const PointsAdjustmentForm = ({ users = [], onAwardBonus, onApplyPenalty, loading = false }) => {
  const [memberInput, setMemberInput] = useState('');
  const [points, setPoints] = useState('');
  const [actionType, setActionType] = useState('bonus'); // 'bonus' | 'penalty'
  const [reason, setReason] = useState('');
  const [feedback, setFeedback] = useState(null); // { type: 'success' | 'error', message }
  const [confirmingPenalty, setConfirmingPenalty] = useState(false);

  const resolveUserId = (input) => {
    const trimmed = input.trim().toLowerCase();
    const found = users.find(
      (u) =>
        u.username?.toLowerCase() === trimmed ||
        u.email?.toLowerCase() === trimmed ||
        u._id === input.trim()
    );
    return found ? found._id : null;
  };

  const handleSubmit = async (overrideType) => {
    const type = overrideType || actionType;
    setFeedback(null);

    const userId = resolveUserId(memberInput);
    if (!userId) {
      setFeedback({ type: 'error', message: `Member "${memberInput}" not found. Please enter a valid username.` });
      return;
    }

    const ptsNum = parseInt(points, 10);
    if (!ptsNum || ptsNum <= 0 || ptsNum > MAX_POINTS_CHANGE) {
      setFeedback({ type: 'error', message: `Enter a whole number of points from 1 to ${MAX_POINTS_CHANGE}.` });
      return;
    }

    if (!reason.trim()) {
      setFeedback({ type: 'error', message: 'A reason is required for points adjustment.' });
      return;
    }

    if (type === 'penalty' && !confirmingPenalty) {
      setConfirmingPenalty(true);
      return;
    }

    try {
      if (type === 'bonus') {
        await onAwardBonus(userId, ptsNum, reason.trim());
        setFeedback({ type: 'success', message: `Successfully awarded ${ptsNum} bonus points.` });
      } else {
        await onApplyPenalty(userId, ptsNum, reason.trim());
        setFeedback({ type: 'success', message: `Successfully applied ${ptsNum} penalty points.` });
      }
      setMemberInput('');
      setPoints('');
      setReason('');
      setConfirmingPenalty(false);
    } catch (err) {
      setFeedback({ type: 'error', message: err.message || 'Points adjustment failed.' });
      setConfirmingPenalty(false);
    }
  };

  return (
    <section className="admin-section" aria-label="Points adjustment form">
      <div className="admin-section-header">
        <h2 className="admin-section-title font-label">GIVE A BONUS OR A PENALTY</h2>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          handleSubmit();
        }}
        noValidate
      >
        <div className="admin-form-group">
          <label htmlFor="points-member" className="admin-form-label font-label">
            MEMBER USERNAME
          </label>
          <input
            id="points-member"
            type="text"
            className="admin-form-input"
            list="member-suggestions"
            placeholder="e.g. clara_mends"
            value={memberInput}
            onChange={(e) => setMemberInput(e.target.value)}
            disabled={loading}
          />
          <datalist id="member-suggestions">
            {users.map((u) => (
              <option key={u._id} value={u.username} />
            ))}
          </datalist>
        </div>

        <div className="admin-form-row">
          <div className="admin-form-group">
            <label htmlFor="points-amount" className="admin-form-label font-label">
              POINTS
            </label>
            <input
              id="points-amount"
              type="number"
              min="1"
              max={MAX_POINTS_CHANGE}
              step="1"
              className="admin-form-input"
              placeholder="e.g. 25"
              value={points}
              onChange={(e) => setPoints(e.target.value)}
              disabled={loading}
            />
          </div>

          <div className="admin-form-group">
            <label htmlFor="points-type" className="admin-form-label font-label">
              TYPE
            </label>
            <select
              id="points-type"
              className="admin-form-select"
              value={actionType}
              onChange={(e) => {
                setActionType(e.target.value);
                setConfirmingPenalty(false);
              }}
              disabled={loading}
            >
              <option value="bonus">Bonus (+)</option>
              <option value="penalty">Penalty (&minus;)</option>
            </select>
          </div>
        </div>

        <div className="admin-form-group">
          <label htmlFor="points-reason" className="admin-form-label font-label">
            REASON (SHOWN TO THE MEMBER)
          </label>
          <input
            id="points-reason"
            type="text"
            className="admin-form-input"
            placeholder="e.g. Quality contribution or listing mismatch"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            disabled={loading}
          />
        </div>

        {confirmingPenalty ? (
          <div className="admin-inline-confirm" role="alert">
            <span style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-red)' }}>
              Are you sure you want to deduct {points} penalty points from {memberInput}?
            </span>
            <div className="admin-inline-actions">
              <button
                type="button"
                className="admin-btn admin-btn-danger-outline"
                onClick={() => handleSubmit('penalty')}
                disabled={loading}
              >
                {loading ? 'Deducting...' : 'Yes, Apply Penalty'}
              </button>
              <button
                type="button"
                className="admin-btn admin-btn-outline"
                onClick={() => setConfirmingPenalty(false)}
                disabled={loading}
              >
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <div className="admin-form-actions">
            <button
              type="button"
              className="admin-btn admin-btn-primary"
              onClick={() => handleSubmit('bonus')}
              disabled={loading}
            >
              {loading ? 'Processing...' : 'Give bonus'}
            </button>
            <button
              type="button"
              className="admin-btn admin-btn-danger-outline"
              onClick={() => handleSubmit('penalty')}
              disabled={loading}
            >
              {loading ? 'Processing...' : 'Apply penalty'}
            </button>
          </div>
        )}

        {feedback && (
          <div
            className={`admin-form-feedback ${feedback.type === 'success' ? 'is-success' : 'is-error'}`}
            role={feedback.type === 'error' ? 'alert' : 'status'}
          >
            {feedback.message}
          </div>
        )}
      </form>
    </section>
  );
};

export default PointsAdjustmentForm;
