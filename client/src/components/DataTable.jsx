import { useEffect, useMemo, useRef, useState } from 'react';
import DataTableLib from 'datatables.net-dt';
import 'datatables.net-dt/css/dataTables.dataTables.css';

export default function DataTable({
  columns = [],
  data = [],
  order = [[1, 'asc']],
  pageLength = 25,
  onAction,
  onSelectToggle,
  toolbarRight = null,
}) {
  const tableRef = useRef(null);
  const dtRef = useRef(null);
  const [searchQuery, setSearchQuery] = useState('');

  const header = useMemo(
    () => columns.map((c) => c.title || ''),
    [columns]
  );

  useEffect(() => {
    if (!tableRef.current) return undefined;
    if (dtRef.current) {
      dtRef.current.destroy();
      dtRef.current = null;
    }

    dtRef.current = new DataTableLib(tableRef.current, {
      data,
      columns,
      order,
      pageLength,
      lengthMenu: [10, 25, 50, 100],
      autoWidth: false,
      deferRender: true,
      dom: 'rt<"dt-footer"lip>',
      language: {
        search: '',
        lengthMenu: 'Show _MENU_ rows',
        info: 'Showing _START_ to _END_ of _TOTAL_',
        infoEmpty: 'No rows',
        zeroRecords: 'No matching records',
      },
    });
    if (searchQuery) {
      dtRef.current.search(searchQuery).draw();
    }

    const handleAction = (e) => {
      const target = e.target.closest('[data-action][data-id]');
      if (!target || !onAction) return;
      e.preventDefault();
      onAction(target.dataset.action, target.dataset.id);
    };
    const handleSelect = (e) => {
      const target = e.target.closest('input[data-row-select][data-id]');
      if (!target || !onSelectToggle) return;
      onSelectToggle(target.dataset.id, !!target.checked);
    };

    tableRef.current.addEventListener('click', handleAction);
    tableRef.current.addEventListener('change', handleSelect);

    return () => {
      tableRef.current?.removeEventListener('click', handleAction);
      tableRef.current?.removeEventListener('change', handleSelect);
      if (dtRef.current) {
        dtRef.current.destroy();
        dtRef.current = null;
      }
    };
  }, [columns, data, onAction, onSelectToggle, order, pageLength]);

  useEffect(() => {
    if (!dtRef.current) return;
    dtRef.current.search(searchQuery).draw();
  }, [searchQuery]);

  return (
    <div className="datatable-wrap">
      <div className="dt-external-toolbar">
        <div className="dt-toolbar-right">
          {toolbarRight}
          <label className="dt-search-label">
            <span>Search:</span>
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search in table..."
            />
          </label>
        </div>
      </div>
      <table ref={tableRef} className="display datatable-dark" style={{ width: '100%' }}>
        <thead>
          <tr>
            {header.map((h, idx) => <th key={`${h}-${idx}`}>{h}</th>)}
          </tr>
        </thead>
      </table>
    </div>
  );
}
