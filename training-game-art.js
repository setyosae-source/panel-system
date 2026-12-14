/* Small scalable illustrations: no external image service or bitmap text. */
window.TrainingGameArt=(()=>{
 const paths={
  battery:'<rect x="10" y="19" width="60" height="42" rx="6"/><path d="M20 19V12H30V19M50 19V12H60V19"/><path class="art-gold" d="M44 25L28 44H39L35 57L54 36H42Z"/>',
  rectifier:'<path d="M12 27L31 14H67V53L48 66H12Z"/><path d="M12 27H48L67 14M48 27V66"/><path d="M21 34V51M29 34V51M37 34V51M34 20H57"/><circle class="art-gold" cx="58" cy="45" r="3"/>',
  inverter:'<rect x="10" y="15" width="60" height="48" rx="7"/><path d="M17 22H63V50H17Z"/><path class="art-cyan" d="M22 37Q28 18 35 37T49 37T60 37"/><path d="M21 57H38M53 57H60"/>',
  bypass:'<rect x="13" y="12" width="54" height="54" rx="9"/><circle cx="40" cy="39" r="17"/><path class="art-red" d="M36 44L51 20L58 25L43 49Z"/>',
  load:'<path d="M10 65V34L28 25V36L46 25V36H68V65Z"/><path d="M58 36V12H67V36M18 44H26V52H18ZM34 44H42V52H34ZM50 44H58V52H50Z"/>',
  source:'<path d="M18 68L40 8L62 68M23 52H57M29 34H51M33 24H47M12 34H68M20 21H60M28 65H52M40 8V70"/>',
  lamp:'<path d="M27 46C8 25 25 8 40 8S72 25 53 46L49 52H31Z"/><path d="M31 58H49M34 65H46M36 70H44"/>',
  plc:'<rect x="8" y="16" width="64" height="47" rx="5"/><path d="M17 24H35V48H17ZM43 24H62V35H43ZM43 43H48M55 43H61M43 50H48M55 50H61M14 11V16M25 11V16M36 11V16M48 11V16M59 11V16"/>',
  scada:'<rect x="7" y="12" width="66" height="45" rx="5"/><path d="M30 57V66H50V57M23 67H57M14 43L25 30L36 39L51 22L65 30"/>',
  pump:'<circle cx="40" cy="43" r="20"/><path d="M16 43H6V23H23M40 23V11H70V28H58M22 62V69H58V62"/><path class="art-cyan" d="M31 43L46 34L44 49Z"/>',
  ac:'<rect x="8" y="12" width="64" height="38" rx="7"/><path d="M15 37H65M17 44H63M23 55Q14 63 23 71M40 55Q31 63 40 71M57 55Q48 63 57 71"/>',
  bolt:'<path class="art-gold" d="M47 4L14 45H35L28 76L66 30H44Z"/>'
 };
 function icon(kind){return `<svg class="game-art" viewBox="0 0 80 80" aria-hidden="true">${paths[kind]||paths.bolt}</svg>`;}
 return {icon};
})();
