// Floating name tags. Each tag is bound to one dancer object (and therefore to
// that member's record), follows the head bone every frame, and is laid out in
// staggered lanes with leader lines so long names never cover one another.

import * as THREE from 'three';

const SVG = 'http://www.w3.org/2000/svg';
const GAP = 4;
const byLaneThenX = (a, b) => a.lane - b.lane || a.ax - b.ax;

export class NameTags {
  constructor(layer) {
    this.layer = layer;
    this.items = [];
    this.lanes = 1;
    this.laneBase = [0];     // distance of each lane above the lowest one
    this.stackHeight = 0;
    this.bandHeight = 0;
    this._v = new THREE.Vector3();
  }

  build(dancers) {
    this.layer.textContent = '';
    this.svg = document.createElementNS(SVG, 'svg');
    this.svg.setAttribute('aria-hidden', 'true');
    this.layer.append(this.svg);
    this.items = dancers.map((dancer) => {
      const { member } = dancer;
      const el = document.createElement('div');
      el.className = `tag tag--${member.gender}${member.leader ? ' tag--leader' : ''}`;
      el.dir = 'ltr';
      el.lang = 'en';
      el.dataset.dancer = member.id;
      el.dataset.gender = member.gender;
      if (member.leader) {
        const badge = document.createElement('span');
        badge.className = 'tag__badge';
        badge.textContent = 'LEADER';
        el.append(badge);
      }
      const name = document.createElement('span');
      name.className = 'tag__name';
      name.textContent = member.name;
      el.append(name);
      this.layer.append(el);
      const line = document.createElementNS(SVG, 'line');
      line.setAttribute('class', `tag-line tag-line--${member.gender}`);
      this.svg.append(line);
      return { dancer, el, line, w: 0, h: 0, ax: 0, ay: 0, x: 0, y: 0, lane: 0, visible: true, fresh: true };
    });
    this._order = this.items.slice();
  }

  /**
   * Sizes the tags for a screen.
   * @param width     layer width in px
   * @param pitch     expected on-screen distance between neighbouring dancers, px
   * @returns the vertical space the tags need, in px
   */
  measure(width, pitch, compact = width < 600) {
    if (!this.items.length) return 0;
    this.layer.classList.toggle('tags--compact', compact);
    const preferred = compact ? 86 : width < 1100 ? 118 : 150;
    this.lanes = Math.max(1, Math.min(5, Math.ceil((preferred + GAP) / Math.max(20, pitch))));
    const maxWidth = Math.min(preferred, Math.max(compact ? 72 : 90, this.lanes * pitch - GAP));
    for (const item of this.items) item.el.style.maxWidth = `${Math.floor(maxWidth)}px`;
    for (const item of this.items) {
      item.w = item.el.offsetWidth;
      item.h = item.el.offsetHeight;
      item.badge = item.el.querySelector('.tag__badge')?.offsetHeight / 2 || 0;   // sits on the top edge
      item.fresh = true;
    }
    this.items.forEach((item, i) => { item.lane = i % this.lanes; });
    // Every lane is only as tall as its own tallest tag.
    this.stackHeight = 0;
    this.laneBase = [];
    for (let lane = 0; lane < this.lanes; lane++) {
      this.laneBase[lane] = this.stackHeight;
      const tallest = Math.max(0, ...this.items.filter((i) => i.lane === lane).map((i) => i.h + i.badge));
      this.stackHeight += tallest + GAP + 2;
    }
    this.bandHeight = this.stackHeight + 10;
    return this.bandHeight;
  }

  update(camera, width, height, dt, minTop) {
    if (!this.items.length) return;
    const v = this._v;
    let top = Infinity, mean = 0, count = 0;
    for (const item of this.items) {
      item.dancer.headAnchor(v).project(camera);
      item.ax = (v.x * 0.5 + 0.5) * width;
      item.ay = (-v.y * 0.5 + 0.5) * height;
      item.visible = v.z < 1 && item.ax > 4 && item.ax < width - 4;
      if (item.visible) { top = Math.min(top, item.ay); mean += item.ay; count++; }
    }
    mean /= count || 1;
    const k = 1 - Math.exp(-dt * 18);
    this._base = this._base === undefined || !Number.isFinite(this._base) ? top : this._base + (top - this._base) * (1 - Math.exp(-dt * 5));
    // Never let the stack climb under the header.
    const lowest = minTop + this.stackHeight;
    const base = Math.max(this._base, lowest);

    for (const item of this.items) {
      const bob = Math.max(-2, Math.min(2, (item.ay - mean) * 0.15));
      const x = Math.max(item.w / 2 + 2, Math.min(width - item.w / 2 - 2, item.ax));
      const y = base - 4 - this.laneBase[item.lane] + bob;
      if (item.fresh) { item.x = x; item.fresh = false; }
      else item.x += (x - item.x) * k;
      item.y = y;
    }

    // Push apart tags that share a lane (heads can drift together while dancing).
    this._order.sort(byLaneThenX);
    for (let start = 0; start < this._order.length;) {
      let end = start + 1;
      while (end < this._order.length && this._order[end].lane === this._order[start].lane) end++;
      let edge = 2;
      for (let i = start; i < end; i++) {
        const it = this._order[i];
        if (!it.visible) continue;
        it.x = Math.max(it.x, edge + it.w / 2);
        edge = it.x + it.w / 2 + GAP;
      }
      edge = width - 2;
      for (let i = end - 1; i >= start; i--) {
        const it = this._order[i];
        if (!it.visible) continue;
        it.x = Math.min(it.x, edge - it.w / 2);
        edge = it.x - it.w / 2 - GAP;
      }
      start = end;
    }

    for (const item of this.items) {
      const { el, line } = item;
      el.style.visibility = item.visible ? 'visible' : 'hidden';
      line.style.visibility = el.style.visibility;
      el.style.transform = `translate3d(${(item.x - item.w / 2).toFixed(1)}px, ${(item.y - item.h).toFixed(1)}px, 0)`;
      line.setAttribute('x1', item.x.toFixed(1));
      line.setAttribute('y1', item.y.toFixed(1));
      line.setAttribute('x2', item.ax.toFixed(1));
      line.setAttribute('y2', Math.max(item.y, item.ay).toFixed(1));
    }
  }

  reset() { this._base = undefined; for (const i of this.items) i.fresh = true; }
}
