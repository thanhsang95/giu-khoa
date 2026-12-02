// Gộp các clip animation (GLB chỉ có xương, ví dụ từ Tripo retarget hoặc Mixamo) vào một GLB model đã rig.
// node tools/merge-clips.mjs <model.glb> <out.glb> <tên>=<clip.glb> [<tên>=<clip.glb> ...]
// Kênh animation được nối vào node cùng tên trong model; clip đặt tên theo <tên> (idle, walk, run...).
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";

await MeshoptDecoder.ready; await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });
const [modelPath, outPath, ...pairs] = process.argv.slice(2);
if (!modelPath || !outPath || !pairs.length) { console.error("Cách dùng: node tools/merge-clips.mjs model.glb out.glb idle=a.glb walk=b.glb"); process.exit(1); }

const doc = await io.read(modelPath), root = doc.getRoot(), buffer = root.listBuffers()[0];
const byName = new Map(root.listNodes().map(n => [n.getName(), n]));
for (const a of root.listAnimations()) a.dispose(); // bỏ clip cũ (nếu có) để tên clip rõ ràng

for (const pair of pairs) {
  const [name, file] = pair.split("=");
  const clipDoc = await io.read(file);
  for (const src of clipDoc.getRoot().listAnimations()) {
    const anim = doc.createAnimation(name); let ok = 0, miss = 0;
    for (const ch of src.listChannels()) {
      const target = byName.get(ch.getTargetNode()?.getName()); if (!target) { miss++; continue; }
      const s = ch.getSampler(), acc = a => doc.createAccessor().setType(a.getType()).setArray(a.getArray().slice()).setBuffer(buffer);
      const sampler = doc.createAnimationSampler().setInput(acc(s.getInput())).setOutput(acc(s.getOutput())).setInterpolation(s.getInterpolation());
      anim.addSampler(sampler).addChannel(doc.createAnimationChannel().setTargetNode(target).setTargetPath(ch.getTargetPath()).setSampler(sampler));
      ok++;
    }
    console.log(`${name}: ${ok} kênh` + (miss ? `, ${miss} kênh không tìm thấy node` : ""));
    break; // mỗi file clip lấy animation đầu tiên
  }
}
await io.write(outPath, doc);
console.log("→", outPath);
