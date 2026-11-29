import React from 'react';

const AdminStatsCards = ({ stats = {} }) => {
  const pendingItems = stats.pendingItems ?? 0;
  const totalUsers = stats.totalUsers ?? 0;
  const completedSwaps = stats.completedSwaps ?? stats.totalSwaps ?? 0;
  const mismatchReports = stats.mismatchReports ?? 0;

  return (
    <div className="admin-stats-grid" aria-label="Admin system statistics">
      <div className="admin-stat-card">
        <span className="admin-stat-label">WAITING FOR REVIEW</span>
        <span className="admin-stat-value">{pendingItems}</span>
      </div>

      <div className="admin-stat-card">
        <span className="admin-stat-label">MEMBERS</span>
        <span className="admin-stat-value">{totalUsers}</span>
      </div>

      <div className="admin-stat-card">
        <span className="admin-stat-label">COMPLETED SWAPS</span>
        <span className="admin-stat-value">{completedSwaps}</span>
      </div>

      <div className="admin-stat-card">
        <span className="admin-stat-label">MISMATCH REPORTS</span>
        <span className="admin-stat-value">{mismatchReports}</span>
      </div>
    </div>
  );
};

export default AdminStatsCards;
