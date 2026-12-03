// Readme section only: map processing is planned, not represented as implemented.
import './operations.css';
export function installPhotoMaterials(){
 const importer=document.querySelector('#home [data-mode="photos"]');
 const entry=document.createElement('button');entry.className='mode';entry.id='photoMaterials';
 entry.innerHTML='<b>PHOTO MATERIALS</b><span>Your photos → reusable game materials · workflow guide</span>';
 importer.after(entry);
 const panel=document.createElement('dialog');panel.className='operations';panel.id='photoMaterialsGuide';panel.setAttribute('aria-labelledby','photoMaterialsTitle');
 panel.innerHTML=`<header><h1 id="photoMaterialsTitle">Photo Materials</h1><button type="button" data-close>Close</button></header>
 <p>Turn photos of <strong>pumpkin skins, bark, soil, feathers, fabric, rusty tools and river rocks</strong> into reusable material packs.</p>
 <p role="note"><strong>Current status:</strong> You can save photos through Import Photos. This readme describes the planned offline material workshop; map generation, editing sliders and material-pack export are not connected yet. Existing AI-assisted photo planning is a separate workflow.</p>
 <h2>Photo → Game Material</h2>
 <ol>
 <li><strong>Import photos locally</strong>—keep originals untouched.</li>
 <li><strong>Crop and straighten</strong>, correct color, and reduce uneven lighting.</li>
 <li>Choose <strong>surface material</strong>, <strong>cutout</strong>, or <strong>object photo set</strong>.</li>
 <li>Generate maps locally, with sliders for strength, contrast, scale, seams and mask edges.</li>
 <li>Preview on a sphere, plane, or your actual model under different lighting.</li>
 <li>Save the source photos, settings, maps, physical scale and ownership information together.</li>
 <li>Export appropriate texture sizes for PC, console and mobile.</li>
 </ol>
 <h2>What a photo can become</h2>
 <dl>
 <dt><strong>Color texture</strong></dt><dd>Surface color and detail from your photo. Baked-in shadows need cleanup.</dd>
 <dt><strong>Height map</strong></dt><dd>Estimated raised and recessed surface detail. Adjustable; not measured geometry.</dd>
 <dt><strong>Normal map</strong></dt><dd>Lighting creates the appearance of bumps without extra geometry. Derived from estimated height.</dd>
 <dt><strong>Roughness map</strong></dt><dd>Controls shiny versus matte areas. Estimated and requires adjustment.</dd>
 <dt><strong>Opacity mask</strong></dt><dd>Cuts out leaves, feathers, grass and similar objects. Edges may need manual cleanup.</dd>
 <dt><strong>Seamless texture</strong></dt><dd>Repeats across terrain or large objects. Requires seam removal and repeat testing.</dd>
 <dt><strong>Depth map</strong></dt><dd>Estimates foreground/background distances for reconstruction experiments. Scene depth is not surface height.</dd>
 </dl>
 <p><strong>A single photo cannot reliably reveal true depth, roughness or hidden geometry.</strong> Estimated outputs need review. Multiple overlapping photos are the route toward reconstructing an actual 3D object; reconstruction is not currently connected.</p>
 <h2>Offline-first</h2>
 <p>The planned workshop will use deterministic local processing and manual controls first. Optional local depth and segmentation models can follow. Once installed, these should work offline. Repeated processing should not require cloud AI.</p>
 <button type="button" data-import>OPEN EXISTING PHOTO IMPORTER</button>
 <p class="hint">Saves reference photos locally; does not generate material maps.</p>`;
 document.body.append(panel);
 entry.onclick=()=>panel.showModal();
 panel.querySelector('[data-close]').onclick=()=>panel.close();
 panel.querySelector('[data-import]').onclick=()=>{panel.close();importer.click();};
}
