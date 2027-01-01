import '../lib/src/doubao.dart';

void main() {
  final flashModel = dbModelCatalog.where(
    (model) => model.value == 'doubao-seedance-2-6-flash-261215',
  );
  if (flashModel.length != 1 || flashModel.single.cat != 'video') {
    throw StateError('Seedance 2.6 Flash must be in the video model catalog');
  }
}
