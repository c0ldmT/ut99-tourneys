import {
  type BufferGeometry,
  CanvasTexture,
  Group,
  type Material,
  Mesh,
  MeshBasicMaterial,
  OctahedronGeometry,
  type Scene,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
} from 'three';
import { toThree } from './live-3d-geometry';
import { awayFor, ITEM_MESHES, type ItemStates, type MapItem } from './live-pickups';
import { Model } from './look-render';
import type { MeshPreview } from './types';

/**
 * The map's items in 3D (decision 389): UT's pickup meshes where the server has them (else a
 * small shape in the item colour), turning like UT's pickups. One that was taken is not drawn;
 * power items show the seconds until they are back over their place.
 */

/** A pickup mesh with its textures per slot. */
export interface PickupParts {
  mesh: MeshPreview;
  slots: (string | null)[];
}

/** UT's pickups turn at a `RotationRate` yaw of 5000 (65536 a turn) a second. */
const TURN = (5000 / 65536) * 2 * Math.PI;
/** How high over an item its countdown stands (Unreal units). */
const LABEL_UP = 46;

interface Shown {
  item: MapItem;
  group: Group;
  shape: Mesh;
  model?: Mesh;
  label?: Sprite;
  labelText: string;
}

export class Pickups3D {
  private readonly shapeGeo = new OctahedronGeometry(1, 0);
  private readonly shapeMats: { power: MeshBasicMaterial; item: MeshBasicMaterial };
  private readonly shown: Shown[] = [];
  private readonly models = new Map<
    string,
    Promise<{ geo: BufferGeometry; mats: Material[] } | null>
  >();
  private readonly made: { geo: BufferGeometry; mats: Material[] }[] = [];
  private turn = 0;
  private disposed = false;

  constructor(
    private readonly scene: Scene,
    items: readonly MapItem[],
    private readonly colours: { item: string; power: string; ink: string; font: string },
    /** UT's pickup meshes (none: shapes), and the material of a mesh skin. */
    source?: (name: string) => Promise<PickupParts | null>,
    material?: (flags: number, url: string | null) => Material,
  ) {
    this.shapeMats = {
      power: new MeshBasicMaterial({ color: colours.power }),
      item: new MeshBasicMaterial({ color: colours.item }),
    };
    for (const item of items) {
      const group = new Group();
      group.position.set(...toThree(item.x, item.y, item.z));
      const shape = new Mesh(
        this.shapeGeo,
        item.power ? this.shapeMats.power : this.shapeMats.item,
      );
      shape.scale.set(item.ammo ? 6 : 10, item.ammo ? 6 : 14, item.ammo ? 6 : 10);
      group.add(shape);
      scene.add(group);
      const one: Shown = { item, group, shape, labelText: '' };
      this.shown.push(one);
      const m = ITEM_MESHES[item.cls.toLowerCase()];
      if (m && source && material)
        void this.model(m[0], source, material).then((x) => {
          if (!x || this.disposed) return;
          const mesh = new Mesh(x.geo, x.mats);
          mesh.scale.setScalar(m[1]);
          group.remove(shape);
          group.add(mesh);
          one.model = mesh;
        });
    }
  }

  /** The items as they are at `t` (ms; null: all there, the mod sent nothing), turned on. */
  frame(states: ItemStates | null, t: number, dt: number): void {
    this.turn = (this.turn + dt * TURN) % (2 * Math.PI);
    this.shown.forEach((s, i) => {
      const away = states ? awayFor(states, i, t) : 0;
      s.group.visible = away === 0;
      s.group.rotation.y = this.turn;
      // power items: the seconds until they are back
      const text = away > 0 && s.item.power ? String(Math.ceil(away)) : '';
      if (text !== s.labelText) {
        s.labelText = text;
        this.setLabel(s, text);
      }
    });
  }

  dispose(): void {
    this.disposed = true;
    for (const s of this.shown) {
      this.scene.remove(s.group);
      if (s.label) this.dropLabel(s.label);
    }
    for (const m of this.made) {
      m.geo.dispose();
      for (const x of m.mats) x.dispose();
    }
    this.shapeGeo.dispose();
    this.shapeMats.power.dispose();
    this.shapeMats.item.dispose();
  }

  /** A pickup mesh, loaded once for all items that use it. */
  private model(
    name: string,
    source: (name: string) => Promise<PickupParts | null>,
    material: (flags: number, url: string | null) => Material,
  ) {
    let p = this.models.get(name);
    if (!p) {
      p = source(name)
        .then((parts) => {
          if (!parts || this.disposed) return null;
          const model = new Model(parts.mesh);
          model.pose(0);
          const mats = parts.mesh.materials.map((m) =>
            material(m.flags, parts.slots[m.slot] ?? null),
          );
          const out = { geo: model.geometry, mats };
          this.made.push(out);
          return out;
        })
        .catch(() => null);
      this.models.set(name, p);
    }
    return p;
  }

  private setLabel(s: Shown, text: string): void {
    if (s.label) {
      this.scene.remove(s.label);
      this.dropLabel(s.label);
      s.label = undefined;
    }
    if (!text) return;
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 64;
    const ctx = c.getContext('2d')!;
    ctx.font = `700 40px ${this.colours.font}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 8;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = this.colours.ink;
    ctx.fillStyle = this.colours.power;
    ctx.strokeText(text, 64, 34);
    ctx.fillText(text, 64, 34);
    const tex = new CanvasTexture(c);
    tex.colorSpace = SRGBColorSpace;
    const sprite = new Sprite(
      new SpriteMaterial({ map: tex, transparent: true, depthWrite: false }),
    );
    sprite.scale.set(48, 24, 1);
    const [x, y, z] = toThree(s.item.x, s.item.y, s.item.z + LABEL_UP);
    sprite.position.set(x, y, z);
    this.scene.add(sprite);
    s.label = sprite;
  }

  private dropLabel(l: Sprite): void {
    l.material.map?.dispose();
    l.material.dispose();
  }
}
