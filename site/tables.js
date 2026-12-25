// tva
// A plain table can be wider than a phone: the box around it scrolls, not the
// page. The comparison table has its own layout there and stays as it is.
export const scrollTables = (html) =>
  html.replace(/<table(?: class="table")?>[\s\S]*?<\/table>/g, '<div class="table-scroll">$&</div>');
