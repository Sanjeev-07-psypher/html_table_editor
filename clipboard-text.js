/*
 * Cells as text on the clipboard, in the form Excel and Google Sheets use:
 * a tab between columns and a new line between rows. A cell that has a tab, a new line
 * or a quote in it is put in quotes.
 */
window.ClipboardText = (() => {
    const oneLineEnd = (text) => text.replace(/\r\n?/g, '\n');

    function write(rows) {
        return rows.map(row => row.map(cell =>
            /[\t\r\n"]/.test(cell) ? '"' + cell.replace(/"/g, '""') + '"' : cell
        ).join('\t')).join('\n');
    }

    function read(copied) {
        // Excel ends the last row with a new line as well
        const text = oneLineEnd(copied).replace(/\n$/, '');
        const rows = [[]];
        let position = 0;
        while (position <= text.length) {
            const quoted = /"((?:[^"]|"")*)"(?=[\t\n]|$)/y;
            const plain = /[^\t\n]*/y;
            quoted.lastIndex = plain.lastIndex = position;
            const match = quoted.exec(text);
            const cell = match ? match[1].replace(/""/g, '"') : plain.exec(text)[0];
            rows[rows.length - 1].push(cell);
            position += match ? match[0].length : cell.length;
            if (text[position] === '\n') rows.push([]);
            position++;
        }
        return rows;
    }

    // Some systems change the line ends of copied text
    const same = (a, b) => oneLineEnd(a) === oneLineEnd(b);

    return { write, read, same };
})();
