Grouping rows is a common request for a React table: show orders by region, with a total for each region, and let people open and close each group. Two of the best-known React data grids charge for it. In December 2026, row grouping is part of [MUI X](https://mui.com/pricing/) Premium and [AG Grid](https://www.ag-grid.com/license-pricing/) Enterprise.

You don't have to pay for it. This guide shows three free ways, using the same five orders each time. We ran all three and they gave the same totals.

**Disclosure:** Tekivex makes the grid in option 3. Options 1 and 2 don't use it.

## Which one should you use?

| | Best when | You write |
| --- | --- | --- |
| **1. Plain React** | You have a few hundred rows and simple needs | Everything, about 60 lines |
| **2. TanStack Table** | You want full control of the HTML and styling | The markup, about 75 lines |
| **3. A ready-made grid** | You want sorting, filtering, keyboard support and large lists handled for you | The columns, about 20 lines |

## The data

Save this as `orders.ts`. All three examples use it. One amount is missing on purpose, because real data has gaps.

```ts
export type Order = {
  id: number;
  region: string;
  customer: string;
  amount: number | null;
};

export const orders: Order[] = [
  { id: 1, region: 'Europe', customer: 'Acorn', amount: 1200 },
  { id: 2, region: 'Americas', customer: 'Cedar', amount: 450 },
  { id: 3, region: 'Europe', customer: 'Birch', amount: 800 },
  { id: 4, region: 'Americas', customer: 'Dogwood', amount: 950 },
  { id: 5, region: 'Europe', customer: 'Elm', amount: null },
];
```

## Option 1: plain React, no library

A `Map` collects the rows for each region. Each group gets its own `<tbody>` with a button that opens and closes it.

```tsx
import { useMemo, useState } from 'react';
import { orders, type Order } from './orders';

function groupByRegion(rows: Order[]) {
  const groups = new Map<string, Order[]>();
  for (const row of rows) {
    const group = groups.get(row.region);
    if (group) group.push(row);
    else groups.set(row.region, [row]);
  }
  return [...groups];
}

const total = (rows: Order[]) =>
  rows.reduce((sum, row) => sum + (row.amount ?? 0), 0);

export function PlainTable() {
  const groups = useMemo(() => groupByRegion(orders), []);
  const [closed, setClosed] = useState<string[]>([]);

  const toggle = (region: string) =>
    setClosed((now) =>
      now.includes(region) ? now.filter((r) => r !== region) : [...now, region],
    );

  return (
    <table>
      <thead>
        <tr>
          <th scope="col">Customer</th>
          <th scope="col">Amount</th>
        </tr>
      </thead>
      {groups.map(([region, rows]) => {
        const open = !closed.includes(region);
        return (
          <tbody key={region}>
            <tr>
              <th scope="rowgroup">
                <button aria-expanded={open} onClick={() => toggle(region)}>
                  {region} ({rows.length})
                </button>
              </th>
              <td>{total(rows)}</td>
            </tr>
            {open &&
              rows.map((row) => (
                <tr key={row.id}>
                  <td>{row.customer}</td>
                  <td>{row.amount}</td>
                </tr>
              ))}
          </tbody>
        );
      })}
    </table>
  );
}
```

Two details are easy to miss. The button is a real `<button>` with `aria-expanded`, so it works from the keyboard and a screen reader can say whether the group is open. And a `Map` keeps groups in the order they first appear in your data, so sort the rows first if you want the groups in alphabetical order.

This is all many pages need. It gets harder when you add sorting, filtering, groups inside groups or thousands of rows.

## Option 2: TanStack Table

[TanStack Table](https://tanstack.com/table) does the grouping and the totals, and you write the HTML. It's free and MIT licensed.

```bash
npm install @tanstack/react-table
```

This code is for **version 9**. Many tutorials still show version 8, where you called `useReactTable` and passed `getGroupedRowModel()` as an option. In version 9 you use `useTable` and list the features you want.

```tsx
import {
  aggregationFn_sum,
  columnGroupingFeature,
  createColumnHelper,
  createExpandedRowModel,
  createGroupedRowModel,
  rowAggregationFeature,
  rowExpandingFeature,
  tableFeatures,
  useTable,
} from '@tanstack/react-table';
import { orders, type Order } from './orders';

const features = tableFeatures({
  columnGroupingFeature,
  groupedRowModel: createGroupedRowModel(),
  rowExpandingFeature,
  expandedRowModel: createExpandedRowModel(),
  rowAggregationFeature,
  aggregationFns: { sum: aggregationFn_sum },
});

const helper = createColumnHelper<typeof features, Order>();
const columns = helper.columns([
  helper.accessor('region', { header: 'Region' }),
  helper.accessor('customer', { header: 'Customer' }),
  helper.accessor('amount', { header: 'Amount', aggregationFn: 'sum' }),
]);

export function TanStackTable() {
  const table = useTable({
    features,
    columns,
    data: orders,
    initialState: { grouping: ['region'], expanded: true },
  });

  return (
    <table>
      <thead>
        {table.getHeaderGroups().map((group) => (
          <tr key={group.id}>
            {group.headers.map((header) => (
              <th key={header.id} scope="col">
                <table.FlexRender header={header} />
              </th>
            ))}
          </tr>
        ))}
      </thead>
      <tbody>
        {table.getRowModel().rows.map((row) => (
          <tr key={row.id}>
            {row.getAllCells().map((cell) => (
              <td key={cell.id}>
                {cell.getIsGrouped() ? (
                  <button
                    aria-expanded={row.getIsExpanded()}
                    onClick={row.getToggleExpandedHandler()}
                  >
                    {String(cell.getValue())} ({row.subRows.length})
                  </button>
                ) : cell.getIsPlaceholder() ? null : cell.getIsAggregated() ? (
                  cell.column.id === 'amount' && String(cell.getValue())
                ) : (
                  <table.FlexRender cell={cell} />
                )}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
```

A cell in a grouped table can be one of four things, and the code checks for each: the group's name, an empty placeholder, a total, or a normal value. If you show every cell the same way, values repeat where they should be blank.

To group by two levels, add a second column to `grouping`, such as `['region', 'customer']`.

## Option 3: a ready-made grid

[Tekivex UI](/product/tekivex-ui) includes a grid with row grouping. It's free, MIT licensed and has no paid version.

```bash
npm install tekivex-ui
```

```tsx
import { ThemeProvider, TkxDataGrid, type DataGridColumn } from 'tekivex-ui';
import 'tekivex-ui/styles';
import { orders, type Order } from './orders';

const columns: DataGridColumn<Order>[] = [
  { key: 'region', header: 'Region' },
  { key: 'customer', header: 'Customer' },
  { key: 'amount', header: 'Amount', align: 'right', aggregate: 'sum' },
];

export function ReadyMadeGrid() {
  return (
    <ThemeProvider mode="auto">
      <TkxDataGrid data={orders} rowKey="id" columns={columns} groupBy="region" />
    </ThemeProvider>
  );
}
```

This is what it draws:

![A grid of orders grouped by region. Europe has 3 rows and a total of 2000. Americas has 2 rows and a total of 1400.](/images/guides/react-row-grouping-grid.png)

For groups inside groups, pass a list: `groupBy={['region', 'customer']}`. To start with every group closed, add `defaultExpandedGroups="none"`.

You can see it with your own data before installing anything: [paste a CSV](/ui/csv-to-grid/), and the page shows a working grid and the code for it. Your data stays in your browser.

**What it doesn't have:** number and date filters, sorting by several columns, Excel export and pivoting. If you need those, look at MUI X or AG Grid. Our [comparison page](/ui/mui-data-grid-alternative/) lists the differences, including the ones that don't favour us.

## Three mistakes that give wrong totals

**1. Counting blank cells as zero in an average.** Europe has amounts of 1,200 and 800, and one blank. The average of the known amounts is 1,000. If your code turns the blank into 0 and divides by 3, you get 666.67. We tested this with the libraries above:

| Blank cell is | TanStack Table 9.3.8 `mean` | Tekivex UI 5.3.2 `avg` |
| --- | --- | --- |
| `null` | 1,000 | 1,000 |
| an empty string, `''` | 666.67 | 1,000 |

Data from a CSV file usually has empty strings, so turn them into `null` before you use TanStack's `mean`. Our own grid got both cases wrong until version 5.3.1.

**2. Adding text instead of numbers.** Values read from a CSV or a form are often strings. In JavaScript, starting at 0 and adding `'1200'` and `'800'` gives `'01200800'`. Convert the values with `Number()` when you load the data.

**3. Averaging the averages.** Suppose one group has 2 orders averaging 1,000 and another has 8 orders averaging 500. The overall average is 600, not 750. For a grand total, always go back to the original rows.

## When there are thousands of rows

The first two examples put every open row on the page. That is fine for a few hundred, but thousands of table rows can make a page slow. You have three choices:

- Start with the groups closed, so only the group rows are drawn.
- Draw only the rows on screen. [TanStack Virtual](https://tanstack.com/virtual) adds this to TanStack Table, and the Tekivex UI grid does it once you set `maxHeight` and have 50 rows or more.
- Group on the server and load a group's rows when it's opened. This is best when the data is too big to send at once.

## The files

You can download the exact files we ran: [orders.ts](/examples/react-row-grouping/orders.ts.txt), [PlainTable.tsx](/examples/react-row-grouping/PlainTable.tsx.txt), [TanStackTable.tsx](/examples/react-row-grouping/TanStackTable.tsx.txt) and [ReadyMadeGrid.tsx](/examples/react-row-grouping/ReadyMadeGrid.tsx.txt). Remove `.txt` from the names.

We used React 19.3.1, TypeScript 5.9.3, @tanstack/react-table 9.3.8 and tekivex-ui 5.3.2 on December 25, 2026. We built one app with all three, opened it in Chromium, compared the rows and totals, and closed a group in each.

## Sources

- [MUI X pricing](https://mui.com/pricing/) and [AG Grid licensing](https://www.ag-grid.com/license-pricing/), for which plan includes row grouping, checked in December 2026
- [TanStack Table](https://tanstack.com/table), version 9.3.8, MIT licence, with the grouping and aggregation notes that come in its npm package
- [Tekivex UI source code](https://github.com/novaai0401-ui/tekivex-ui), MIT licence

## How this guide was made

This guide was drafted with an AI assistant, which also ran the tests described above. It is credited to the Tekivex team rather than to a named person because no individual author wrote it or repeated the tests. If you find a mistake, [tell us](/contact) and we will correct it and note the change.

*MUI X, AG Grid and TanStack are the products of their respective owners. Tekivex is not affiliated with or endorsed by them.*
