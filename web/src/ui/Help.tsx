import { Dialog } from './common';

const CONTROLS: [string, string][] = [
  ['1 – 8', 'Choose a building slot; press again for the next variant'],
  ['Left click', 'Place the building; with no tool, inspect a building'],
  ['Drag a belt', 'Lay a line that turns corners by itself'],
  ['R / Shift+R', 'Rotate the tool or the building under the cursor'],
  ['Right click or X', 'Remove; drag to remove many'],
  ['Q', 'Pick the building under the cursor as your tool'],
  ['Ctrl/Cmd + Z', 'Undo the last build or removal'],
  ['Middle drag, Space + drag', 'Pan the view'],
  ['W A S D, arrows', 'Pan the view'],
  ['Wheel, pinch', 'Zoom at the cursor'],
  ['Two-finger swipe', 'Pan on a trackpad'],
  ['Space', 'Pause or resume'],
  [', and .', 'Slower and faster'],
  ['P', 'Patent Office'],
  ['N', 'Notebook'],
  ['C', 'Contracts'],
  ['E', 'Great Exhibition'],
  ['/', 'Search in the open panel'],
  ['Esc', 'Cancel, leave a search field, close a panel, or open the menu'],
  ['F1 or ?', 'This sheet'],
];

const TOUCH: [string, string][] = [
  ['Tap', 'Place, or inspect with no tool chosen'],
  ['Long press', 'Remove'],
  ['One finger drag', 'Pan with no tool; lay a line with a belt'],
  ['Two fingers', 'Zoom and pan'],
];

function Table({ rows, caption }: { rows: [string, string][]; caption: string }) {
  return (
    <table className="table keys">
      <caption>{caption}</caption>
      <tbody>
        {rows.map(([k, v]) => (
          <tr key={k}>
            <th scope="row">
              <kbd>{k}</kbd>
            </th>
            <td>{v}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function Help() {
  return (
    <Dialog title="Controls">
      <Table rows={CONTROLS} caption="Keyboard and mouse" />
      <Table rows={TOUCH} caption="Touch" />
      <p className="muted small">
        Every machine accepts every item. Something never made before is an invention: patent it before the rivals do.
      </p>
    </Dialog>
  );
}
